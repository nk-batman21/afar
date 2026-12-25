//! The relay's HTTP routes, as `relay/src/index.ts` and `Room.route` answer
//! them: the same paths, bodies, limits, status codes and CORS headers.

use std::{convert::Infallible, net::SocketAddr, rc::Rc, time::Duration};

use bytes::Bytes;
use http_body_util::{BodyExt, Full, LengthLimitError, Limited};
use hyper::{
    HeaderMap, Method, Request, Response, StatusCode,
    body::{Body, Incoming},
    header::{self, HeaderValue},
    server::conn::http1,
    service::service_fn,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::{Value, json};
use tokio::{net::TcpListener, task::JoinSet, time::timeout};
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;

use super::{
    Relay, Shared, home, now,
    room::HOST,
    secret::SECRET_HEADER,
    socket,
    wire::{
        Checked, FORBIDDEN, INVALID, NOT_FOUND, TOO_LARGE, credentials, fail, hash_bytes, id,
        integer, is_id, object, param, require, sealed,
    },
};

type Reply = Response<Full<Bytes>>;

pub(crate) const MAX_BODY: usize = 256 * 1024;
const HELLO_MAX: usize = 4095;
const BODY_TIME: Duration = Duration::from_secs(30);
/// What a refusal leaves unread of a request body is read and dropped up to
/// this size: closing a connection on unread bytes resets it, and a client on
/// Windows then loses the answer ("Network connection lost") with it.
const DRAIN_MAX: u64 = 1024 * 1024;
const CORS_METHODS: &str = "GET, POST, DELETE, OPTIONS";
const CORS_HEADERS: &str = "authorization, content-type, x-afar-id";
/// Headers a proxy in front adds: a request carrying one came from outside.
const PROXIED: [&str; 7] = [
    "forwarded",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-real-ip",
    "cf-connecting-ip",
    "true-client-ip",
    "tailscale-funnel-request",
];

/// Serves until `stop`, then shuts down gracefully: no new connections, held
/// mail stored and flushed (`Relay::shut_down`), and a moment for requests
/// that waited on it to answer and for sockets to send their close frames.
pub(crate) async fn serve(
    listener: TcpListener,
    shared: Shared,
    stop: impl Future<Output = ()>,
) -> std::io::Result<()> {
    let mut clients = JoinSet::new();
    let most = shared.borrow().caps.connections;
    tokio::task::spawn_local(super::syncer(Rc::clone(&shared)));
    tokio::pin!(stop);
    loop {
        shared.borrow_mut().connections = clients.len();
        tokio::select! {
            () = &mut stop => break,
            _ = clients.join_next(), if !clients.is_empty() => {}
            accepted = listener.accept(), if clients.len() < most => {
                let Ok((stream, peer)) = accepted else {
                    // Out of descriptors and the like: wait instead of spinning.
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    continue;
                };
                let shared = Rc::clone(&shared);
                clients.spawn_local(async move {
                    let service = service_fn(move |request| handle(request, peer, Rc::clone(&shared)));
                    let _ = http1::Builder::new()
                        .timer(TokioTimer::new())
                        .header_read_timeout(Duration::from_secs(30))
                        .max_buf_size(64 * 1024)
                        .serve_connection(TokioIo::new(stream), service)
                        .with_upgrades()
                        .await;
                });
            }
        }
    }
    drop(listener);
    shared.borrow_mut().shut_down();
    let answered = async { while clients.join_next().await.is_some() {} };
    let _ = tokio::join!(
        timeout(super::CLOSING, answered),
        tokio::time::sleep(super::CLOSING)
    );
    Ok(())
}

fn json_reply(status: u16, value: &Value) -> Reply {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Full::new(Bytes::from(value.to_string())))
        .unwrap()
}

/// What a browser opening the relay's address gets: the phone app when this
/// relay carries one (app.rs), else the plain page (home.rs) at `/` and a
/// JSON 404 elsewhere. hyper leaves the body out of an answer to HEAD.
fn page_reply(shared: &Shared, path: &str, gzip: bool) -> Reply {
    if let Some(app) = &shared.borrow().app {
        let served = app.serve(path, gzip);
        let mut reply = Response::builder().status(served.status);
        for (name, value) in &served.headers {
            reply = reply.header(name, value);
        }
        return reply
            .body(Full::new(Bytes::from_static(served.body)))
            .unwrap();
    }
    if path != "/" {
        return json_reply(404, &json!({"error": "not-found"}));
    }
    home_reply(shared)
}

/// Whether the browser takes a gzip body: `gzip` in Accept-Encoding, not
/// refused with `q=0`. Browsers send it on plain http, where they offer no brotli.
fn accepts_gzip(headers: &HeaderMap) -> bool {
    headers
        .get_all(header::ACCEPT_ENCODING)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .any(|coding| {
            let mut parts = coding.split(';').map(str::trim);
            let name = parts.next().unwrap_or("");
            let refused = parts.any(|p| {
                p.strip_prefix("q=")
                    .is_some_and(|q| q.parse::<f32>().is_ok_and(|q| q == 0.0))
            });
            name.eq_ignore_ascii_case("gzip") && !refused
        })
}

/// The plain page of a relay without the app (home.rs).
fn home_reply(shared: &Shared) -> Reply {
    let page = home::page(shared.borrow().origins.first().map(String::as_str));
    let mut reply = Response::builder().status(StatusCode::OK);
    for (name, value) in home::HEADERS {
        reply = reply.header(name, value);
    }
    reply.body(Full::new(Bytes::from(page))).unwrap()
}

fn ok(status: u16) -> Checked<Reply> {
    Ok(json_reply(status, &json!({"ok": true})))
}

fn cors(mut reply: Reply, origin: Option<&str>) -> Reply {
    let headers = reply.headers_mut();
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = origin
        .filter(|o| !o.is_empty())
        .and_then(|o| HeaderValue::from_str(o).ok())
    {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static(CORS_METHODS),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static(CORS_HEADERS),
        );
        headers.insert(
            header::ACCESS_CONTROL_MAX_AGE,
            HeaderValue::from_static("600"),
        );
    }
    reply
}

async fn handle(
    mut request: Request<Incoming>,
    peer: SocketAddr,
    shared: Shared,
) -> Result<Reply, Infallible> {
    let reply = answer(&mut request, peer, &shared).await;
    drain(request.body_mut()).await;
    Ok(reply)
}

/// Reads and drops what is left of a request body, so the connection stays
/// open for the answer and the next request; a body over `DRAIN_MAX` still
/// closes it.
async fn drain(body: &mut Incoming) {
    if body.is_end_stream() || body.size_hint().lower() > DRAIN_MAX {
        return;
    }
    let mut left = DRAIN_MAX;
    let read = async {
        while let Some(Ok(frame)) = body.frame().await {
            let size = frame.data_ref().map_or(0, |data| data.len() as u64);
            let Some(rest) = left.checked_sub(size) else {
                return;
            };
            left = rest;
        }
    };
    let _ = timeout(BODY_TIME, read).await;
}

/// The answer to one request, refusals included, as the Worker gives it.
async fn answer(request: &mut Request<Incoming>, peer: SocketAddr, shared: &Shared) -> Reply {
    let path = request.uri().path().to_owned();
    if path != "/v1" && !path.starts_with("/v1/") {
        if matches!(*request.method(), Method::GET | Method::HEAD) {
            return page_reply(shared, &path, accepts_gzip(request.headers()));
        }
        return json_reply(404, &json!({"error": "not-found"}));
    }
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .map(|v| v.to_str().unwrap_or("").to_owned());
    let let_in = |o: &str| {
        let relay = shared.borrow();
        relay.allows(o)
            || (relay.app.is_some() && same_origin(request.headers(), o))
            || (is_member_route(&path) && is_secure_origin(o))
    };
    let refused = origin.as_deref().is_some_and(|o| !let_in(o));
    if refused {
        return cors(json_reply(403, &json!({"error": "origin-refused"})), None);
    }
    let reply = route(request, peer, &path, shared)
        .await
        .unwrap_or_else(|refusal| json_reply(refusal.status, &json!({"error": refusal.code})));
    cors(reply, origin.as_deref())
}

/// Whether the route asks for a member's token or a ticket's one-time id. One
/// phone app pairs with several computers, each with a relay of its own, so
/// these answer the app at any https address: no cookie is ever involved, and a
/// page without the token or the id gets nothing. Making a room and /v1/info
/// stay with the listed origins. relay/src/index.ts has the same rule.
fn is_member_route(path: &str) -> bool {
    ticket_route(path).is_some() || room_route(path).is_some()
}

fn is_secure_origin(origin: &str) -> bool {
    origin.starts_with("https://") && super::options::is_origin(origin)
}

/// Whether `origin` is this relay's own address, as the browser named it in
/// Host or a proxy in front (Caddy, a tunnel) in X-Forwarded-Host: the app
/// this relay serves calls it from there. A browser sets Host itself and sends
/// X-Forwarded-Host only after a preflight, which another origin fails; tokens
/// guard every room route anyway. relay/src/app.ts has the same rule.
fn same_origin(headers: &HeaderMap, origin: &str) -> bool {
    let Some(host) = origin
        .strip_prefix("https://")
        .or_else(|| origin.strip_prefix("http://"))
    else {
        return false;
    };
    if !super::options::is_origin(origin) {
        return false;
    }
    let named = |name: header::HeaderName| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .is_some_and(|v| v.trim().eq_ignore_ascii_case(host))
    };
    named(header::HOST) || named(header::HeaderName::from_static("x-forwarded-host"))
}

/// `/v1/tickets/<id>/(hello|reply)`.
fn ticket_route(path: &str) -> Option<(String, &str)> {
    let (key, action) = path.strip_prefix("/v1/tickets/")?.split_once('/')?;
    (is_id(key) && matches!(action, "hello" | "reply")).then(|| (key.to_owned(), action))
}

/// `/v1/rooms/<room>/(ws|devices[/<id>]|tickets|send|poll|turn)`.
fn room_route(path: &str) -> Option<(String, &str, Option<String>)> {
    let (room, rest) = path.strip_prefix("/v1/rooms/")?.split_once('/')?;
    let is_room = room.len() == 32 && room.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if !is_room {
        return None;
    }
    if let Some(device) = rest.strip_prefix("devices/") {
        return is_id(device).then(|| (room.to_owned(), "devices", Some(device.to_owned())));
    }
    matches!(
        rest,
        "ws" | "devices" | "tickets" | "send" | "poll" | "turn"
    )
    .then(|| (room.to_owned(), rest, None))
}

/// A room is made only by a program on this computer, straight to the
/// loopback port: never through Funnel, a tunnel or any proxy in front. The
/// local secret is the barrier (secret.rs); this check is the second one.
fn is_local(headers: &HeaderMap, peer: SocketAddr, port: u16) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let loopback = [
        format!("127.0.0.1:{port}"),
        format!("localhost:{port}"),
        format!("[::1]:{port}"),
    ];
    peer.ip().is_loopback()
        && headers.get_all(header::HOST).iter().count() == 1
        && loopback.iter().any(|name| name.eq_ignore_ascii_case(host))
        && !PROXIED.iter().any(|name| headers.contains_key(*name))
}

async fn read_json(request: &mut Request<Incoming>, max: usize) -> Checked<Value> {
    let declared = request
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    require(declared <= max as u64, TOO_LARGE)?;
    let collected = timeout(BODY_TIME, Limited::new(request.body_mut(), max).collect())
        .await
        .map_err(|_| INVALID)?;
    let bytes = match collected {
        Ok(body) => body.to_bytes(),
        Err(error) if error.downcast_ref::<LengthLimitError>().is_some() => return Err(TOO_LARGE),
        Err(_) => return Err(INVALID),
    };
    require(!bytes.is_empty(), INVALID)?;
    let text = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    serde_json::from_slice(text).map_err(|_| fail(400, "invalid-json"))
}

async fn read_object(
    request: &mut Request<Incoming>,
    max: usize,
) -> Checked<serde_json::Map<String, Value>> {
    let value = read_json(request, max).await?;
    Ok(object(&value)?.clone())
}

fn random_room() -> Checked<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| fail(500, "relay-error"))?;
    Ok(super::wire::hex(&bytes))
}

async fn route(
    request: &mut Request<Incoming>,
    peer: SocketAddr,
    path: &str,
    shared: &Shared,
) -> Checked<Reply> {
    let method = request.method().clone();
    if path == "/v1/info" && method == Method::GET {
        return Ok(json_reply(200, &shared.borrow().info()));
    }
    if path == "/v1/health" && method == Method::GET {
        return Ok(json_reply(200, &shared.borrow().health()));
    }
    let ticket = ticket_route(path);
    let place = room_route(path);
    require(
        path == "/v1/rooms" || ticket.is_some() || place.is_some(),
        NOT_FOUND,
    )?;
    if method == Method::OPTIONS && request.headers().contains_key(header::ORIGIN) {
        return Ok(Response::builder()
            .status(StatusCode::NO_CONTENT)
            .body(Full::default())
            .unwrap());
    }
    if path == "/v1/rooms" && method == Method::POST {
        admit_creation(&mut shared.borrow_mut(), request.headers(), peer)?;
        let data = read_object(request, MAX_BODY).await?;
        let computer = hash_bytes(data.get("computerTokenHash"))?;
        let room = match data.get("room") {
            None => random_room()?,
            Some(Value::String(id))
                if id.len() == 32 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) =>
            {
                id.clone()
            }
            Some(_) => return Err(INVALID),
        };
        shared.borrow_mut().create_room(room.clone(), computer)?;
        super::stored(shared).await;
        return Ok(json_reply(201, &json!({"room": room})));
    }
    let room = match (&ticket, &place) {
        (Some((key, _)), _) => shared.borrow().directory.get(key).cloned(),
        (None, Some((room, _, _))) => Some(room.clone()),
        _ => None,
    }
    .ok_or(NOT_FOUND)?;
    require(shared.borrow().rooms.contains_key(&room), NOT_FOUND)?;
    if let Some((key, action)) = &ticket {
        if *action == "hello" && method == Method::POST {
            {
                let mut relay = shared.borrow_mut();
                if relay.team {
                    let source = relay.source(peer, request.headers());
                    relay.limits.hellos.admit(source, now())?;
                }
            }
            let data = read_object(request, HELLO_MAX).await?;
            {
                let mut relay = shared.borrow_mut();
                let affected = relay
                    .room(&room)?
                    .hello(key, sealed(data.get("sealed")), now())?;
                relay.save(&room)?;
                relay.notify(&room, &affected);
            }
            super::stored(shared).await;
            return ok(201);
        }
        if *action == "reply" && method == Method::GET {
            return read_reply(request, shared, &room, key).await;
        }
    }
    if let Some((_, "ws", _)) = &place
        && method == Method::GET
    {
        return upgrade(request, shared, room);
    }
    let bearer = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| {
            v.get(..7)
                .filter(|p| p.eq_ignore_ascii_case("bearer "))
                .map(|_| &v[7..])
        })
        .filter(|t| !t.is_empty() && !t.contains(char::is_whitespace));
    let who = request
        .headers()
        .get("x-afar-id")
        .and_then(|v| v.to_str().ok());
    let (who, hash) = credentials(who, bearer)?;
    let authorize = || shared.borrow_mut().room(&room)?.authorize(&who, &hash);
    authorize()?;
    let action = place.as_ref().map(|(_, action, _)| *action);
    if action == Some("turn") && method == Method::POST {
        // No TURN service here: calls fall back as on a Worker without one.
        return Err(fail(503, "turn-unavailable"));
    }
    if action == Some("send") && method == Method::POST {
        let input = read_json(request, MAX_BODY).await?;
        authorize()?;
        let (receipts, needs): (Vec<Value>, Vec<_>) = shared
            .borrow_mut()
            .receive(&room, &who, &input, false)?
            .into_iter()
            .unzip();
        super::delivered(shared, &needs).await;
        let answer = if input.is_array() {
            Value::Array(receipts)
        } else {
            receipts
                .into_iter()
                .next()
                .unwrap_or_else(|| json!({"ok": true}))
        };
        return Ok(json_reply(200, &answer));
    }
    let query = request.uri().query().map(str::to_owned);
    let data = if method == Method::POST {
        read_object(request, MAX_BODY).await?
    } else {
        Default::default()
    };
    authorize()?;
    if let Some((key, "reply")) = &ticket
        && method == Method::POST
    {
        require(who == HOST, FORBIDDEN)?;
        let mut relay = shared.borrow_mut();
        relay
            .room(&room)?
            .post_reply(key, sealed(data.get("sealed")), now())?;
        relay.wake(&room, &format!("ticket:{key}"));
        return ok(200);
    }
    let Some((_, action, device)) = place else {
        return Err(NOT_FOUND);
    };
    match (action, device, method.as_str()) {
        ("poll", None, "GET") => {
            let after = param(query.as_deref(), "after", u64::MAX)?;
            let wait = param(query.as_deref(), "wait", 25)?;
            // An HTTP reader sees only what is stored.
            shared.borrow_mut().spill(&room, &who);
            let mut page = shared.borrow().read(&room, &who, after);
            if wait > 0 && page.is_empty() {
                let waiting = shared.borrow_mut().waiter(&room, &who);
                let woken = waiting.notified();
                let _ = timeout(Duration::from_secs(wait), woken).await;
                authorize()?;
                shared.borrow_mut().spill(&room, &who);
                page = shared.borrow().read(&room, &who, after);
            }
            let mut answer = page.to_json();
            // No shared day to fill here: the computer never slows down.
            answer["load"] = json!("ok");
            answer["share"] = json!("ok");
            Ok(json_reply(200, &answer))
        }
        ("tickets", None, "POST") => {
            require(who == HOST, FORBIDDEN)?;
            let key = id(data.get("ticketId"))?;
            let expires = integer(data.get("expiresAt"))?;
            let mut relay = shared.borrow_mut();
            let elsewhere = relay
                .directory
                .get(&key)
                .is_some_and(|holder| *holder != room);
            relay
                .room(&room)?
                .open_ticket(key.clone(), expires, now(), elsewhere)?;
            relay.directory.insert(key, room);
            ok(201)
        }
        ("devices", None, "POST") => {
            require(who == HOST, FORBIDDEN)?;
            let device = id(data.get("deviceId"))?;
            {
                let mut relay = shared.borrow_mut();
                require(
                    !relay.room(&room)?.is_member(&device),
                    fail(409, "device-exists"),
                )?;
                let hash = hash_bytes(data.get("deviceTokenHash"))?;
                relay.room(&room)?.add_device(device, hash)?;
                relay.save(&room)?;
            }
            super::stored(shared).await;
            ok(201)
        }
        ("devices", Some(device), "DELETE") => {
            require(device != HOST && (who == HOST || who == device), FORBIDDEN)?;
            {
                let mut relay = shared.borrow_mut();
                require(relay.room(&room)?.is_member(&device), NOT_FOUND)?;
                relay.room(&room)?.remove_device(&device);
                relay.save(&room)?;
                relay.close_member(&room, &device, 4001, "revoked", None);
                relay.wake(&room, &device);
            }
            super::stored(shared).await;
            ok(200)
        }
        _ => Err(NOT_FOUND),
    }
}

/// Whether this request may make a room: a program on this computer with the
/// local secret, or on a team relay a computer elsewhere, a few an hour from
/// each address; and the access key when one is set.
fn admit_creation(relay: &mut Relay, headers: &HeaderMap, peer: SocketAddr) -> Checked<()> {
    let local =
        is_local(headers, peer, relay.port) && relay.secret.admits(headers.get(SECRET_HEADER));
    require(local || relay.team, fail(403, "local-only"))?;
    let source = relay.source(peer, headers);
    if !local {
        relay.limits.rooms.admit(source, now())?;
    }
    if let Some(key) = relay.access_key.as_mut() {
        key.check(headers.get(header::AUTHORIZATION), source, now())?;
    }
    Ok(())
}

/// The phone waits here for the computer's sealed reply, up to 25 seconds.
async fn read_reply(
    request: &Request<Incoming>,
    shared: &Shared,
    room: &str,
    key: &str,
) -> Checked<Reply> {
    let expires = shared.borrow_mut().room(room)?.ticket_expires(key, now())?;
    let wait = param(request.uri().query(), "wait", 25)? * 1000;
    let mut reply = shared.borrow_mut().room(room)?.take_reply(key, now())?;
    if reply.is_none() && wait > 0 {
        let waiting = shared.borrow_mut().waiter(room, &format!("ticket:{key}"));
        let woken = waiting.notified();
        let _ = timeout(
            Duration::from_millis(wait.min(expires.saturating_sub(now()))),
            woken,
        )
        .await;
        reply = shared.borrow_mut().room(room)?.take_reply(key, now())?;
    }
    let mut relay = shared.borrow_mut();
    if reply.is_some() {
        relay.save(room)?;
    }
    Ok(json_reply(200, &json!({"sealed": reply})))
}

fn upgrade(request: &mut Request<Incoming>, shared: &Shared, room: String) -> Checked<Reply> {
    let headers = request.headers();
    let is_websocket = headers
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.eq_ignore_ascii_case("websocket"));
    let key = headers
        .get(header::SEC_WEBSOCKET_KEY)
        .filter(|_| is_websocket);
    let accept = derive_accept_key(key.ok_or(fail(426, "upgrade-required"))?.as_bytes());
    let pending = hyper::upgrade::on(request);
    tokio::task::spawn_local(socket::run(pending, Rc::clone(shared), room));
    Ok(Response::builder()
        .status(StatusCode::SWITCHING_PROTOCOLS)
        .header(header::UPGRADE, "websocket")
        .header(header::CONNECTION, "Upgrade")
        .header(header::SEC_WEBSOCKET_ACCEPT, accept)
        .body(Full::default())
        .unwrap())
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, net::Ipv4Addr};

    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpStream,
        task::LocalSet,
    };

    use super::*;
    use crate::relay::{
        Relay,
        app::{self, App},
        secret::LocalSecret,
        store::Store,
    };

    #[test]
    fn routes_match_the_worker_patterns() {
        let room = "0123456789abcdef0123456789abcdef";
        assert_eq!(
            ticket_route("/v1/tickets/abc-1/hello"),
            Some(("abc-1".into(), "hello"))
        );
        assert_eq!(ticket_route("/v1/tickets/abc/other"), None);
        assert_eq!(ticket_route("/v1/tickets/a b/hello"), None);
        assert_eq!(
            room_route(&format!("/v1/rooms/{room}/devices/phone")),
            Some((room.into(), "devices", Some("phone".into())))
        );
        assert_eq!(
            room_route(&format!("/v1/rooms/{room}/poll")),
            Some((room.into(), "poll", None))
        );
        assert_eq!(room_route(&format!("/v1/rooms/{room}/push")), None);
        assert_eq!(
            room_route(&format!("/v1/rooms/{}/poll", room.to_uppercase())),
            None
        );
        assert_eq!(
            room_route(&format!("/v1/rooms/{room}/devices/phone/push")),
            None
        );
    }

    #[test]
    fn only_a_direct_loopback_request_makes_a_room() {
        let local: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "127.0.0.1:8788".parse().unwrap());
        assert!(is_local(&headers, local, 8788));
        assert!(!is_local(&headers, "192.0.2.1:5".parse().unwrap(), 8788));
        assert!(!is_local(&headers, local, 8789));
        for proxied in PROXIED {
            let mut through = headers.clone();
            through.insert(proxied, "203.0.113.9".parse().unwrap());
            assert!(!is_local(&through, local, 8788), "{proxied}");
        }
        let mut funnel = HeaderMap::new();
        funnel.insert(header::HOST, "machine.tailnet.ts.net".parse().unwrap());
        assert!(!is_local(&funnel, local, 8788));
    }

    /// Sends `POST /v1/rooms` with the body a moment after the headers, as
    /// fetch in workerd does, and reads the answer's status line and body.
    async fn post_room(
        stream: &mut TcpStream,
        port: u16,
        extra: &str,
        body: &[u8],
    ) -> (String, String) {
        let head = format!(
            "POST /v1/rooms HTTP/1.1\r\nhost: 127.0.0.1:{port}\r\ncontent-length: {}\r\n{extra}\r\n",
            body.len()
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        stream.write_all(body).await.unwrap();
        let mut answer = Vec::new();
        loop {
            let mut chunk = [0u8; 1024];
            let read = stream.read(&mut chunk).await.unwrap();
            assert!(read > 0, "the relay closed the connection");
            answer.extend_from_slice(&chunk[..read]);
            let text = String::from_utf8_lossy(&answer);
            let Some((head, body)) = text.split_once("\r\n\r\n") else {
                continue;
            };
            let length: usize = head
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .unwrap()
                .parse()
                .unwrap();
            if body.len() == length {
                return (head.lines().next().unwrap().to_owned(), body.to_owned());
            }
        }
    }

    #[tokio::test]
    async fn the_home_page_answers_head_with_its_headers_and_no_body() {
        LocalSet::new()
            .run_until(async {
                let dir = tempfile::tempdir().unwrap();
                let (store, rooms) = Store::open(dir.path(), now()).unwrap();
                let secret = LocalSecret::open(dir.path()).unwrap();
                let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
                let port = listener.local_addr().unwrap().port();
                let origins = vec!["https://app.example".to_owned()];
                let relay = Relay::new(store, rooms, origins, port, secret);
                tokio::task::spawn_local(serve(
                    listener,
                    Rc::new(RefCell::new(relay)),
                    std::future::pending(),
                ));
                let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
                    .await
                    .unwrap();
                // HEAD then GET on one connection: a body after HEAD would garble the GET.
                stream
                    .write_all(
                        b"HEAD / HTTP/1.1\r\nhost: a\r\n\r\nGET / HTTP/1.1\r\nhost: a\r\n\r\n",
                    )
                    .await
                    .unwrap();
                let page = home::page(Some("https://app.example"));
                let mut answer = Vec::new();
                while !String::from_utf8_lossy(&answer).ends_with(&page) {
                    let mut chunk = [0u8; 4096];
                    let read = stream.read(&mut chunk).await.unwrap();
                    assert!(read > 0, "the relay closed the connection");
                    answer.extend_from_slice(&chunk[..read]);
                }
                let text = String::from_utf8(answer).unwrap();
                let (head, rest) = text.split_once("\r\n\r\n").unwrap();
                assert!(head.starts_with("HTTP/1.1 200 OK"));
                assert!(rest.starts_with("HTTP/1.1 200 OK"));
                for (name, value) in home::HEADERS {
                    assert!(head.contains(&format!("{name}: {value}")), "{name}");
                }
                assert!(head.contains(&format!("content-length: {}", page.len())));
            })
            .await;
    }

    #[tokio::test]
    async fn a_refusal_sent_before_the_body_arrives_keeps_the_connection() {
        LocalSet::new()
            .run_until(async {
                let dir = tempfile::tempdir().unwrap();
                let (store, rooms) = Store::open(dir.path(), now()).unwrap();
                let secret = LocalSecret::open(dir.path()).unwrap();
                let key = std::fs::read_to_string(dir.path().join("local-secret")).unwrap();
                let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
                let port = listener.local_addr().unwrap().port();
                let relay = Relay::new(store, rooms, Vec::new(), port, secret);
                tokio::task::spawn_local(serve(
                    listener,
                    Rc::new(RefCell::new(relay)),
                    std::future::pending(),
                ));
                let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
                    .await
                    .unwrap();
                let room = format!(r#"{{"computerTokenHash":"{}"}}"#, "A".repeat(43));
                let with_key = format!("x-afar-local-secret: {key}\r\n");
                // Each refusal comes before the body is read; one connection carries them all.
                assert_eq!(
                    post_room(&mut stream, port, "", room.as_bytes()).await,
                    (
                        "HTTP/1.1 403 Forbidden".into(),
                        r#"{"error":"local-only"}"#.into()
                    )
                );
                let oversized = vec![b' '; MAX_BODY + 1];
                assert_eq!(
                    post_room(&mut stream, port, &with_key, &oversized).await,
                    (
                        "HTTP/1.1 413 Payload Too Large".into(),
                        r#"{"error":"too-large"}"#.into()
                    )
                );
                let (status, _) = post_room(&mut stream, port, &with_key, room.as_bytes()).await;
                assert_eq!(status, "HTTP/1.1 201 Created");
            })
            .await;
    }

    #[test]
    fn takes_gzip_unless_the_browser_refuses_it() {
        let with = |value: &str| {
            let mut headers = HeaderMap::new();
            headers.insert(header::ACCEPT_ENCODING, value.parse().unwrap());
            accepts_gzip(&headers)
        };
        assert!(with("gzip, deflate"));
        assert!(with("deflate, GZIP;q=0.5"));
        assert!(!with("gzip;q=0"));
        assert!(!with("identity"));
        assert!(!with("x-gzip-like"));
        assert!(!accepts_gzip(&HeaderMap::new()));
    }

    #[test]
    fn same_origin_is_the_host_the_browser_or_a_proxy_named() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "machine.tailnet.ts.net".parse().unwrap());
        assert!(same_origin(&headers, "https://machine.tailnet.ts.net"));
        assert!(same_origin(&headers, "http://machine.tailnet.ts.net"));
        for other in [
            "https://other.example",
            "https://machine.tailnet.ts.net:8443",
            "https://machine.tailnet.ts.net/",
            "null",
            "",
        ] {
            assert!(!same_origin(&headers, other), "{other}");
        }
        // A team relay reached on a private address, as `--allow-origin http://<ip>:<port>` names it.
        let mut private = HeaderMap::new();
        private.insert(header::HOST, "10.0.0.5:8787".parse().unwrap());
        assert!(same_origin(&private, "http://10.0.0.5:8787"));
        assert!(!same_origin(&private, "http://10.0.0.5:8788"));
        let mut proxied = HeaderMap::new();
        proxied.insert(header::HOST, "127.0.0.1:8787".parse().unwrap());
        proxied.insert(
            "x-forwarded-host",
            "relay.example.com, inner.example".parse().unwrap(),
        );
        assert!(same_origin(&proxied, "https://relay.example.com"));
        assert!(!same_origin(&proxied, "https://inner.example"));
    }

    /// One request on its own connection, read to the end.
    async fn fetch(port: u16, head: &str) -> (String, String) {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .unwrap();
        stream.write_all(head.as_bytes()).await.unwrap();
        let mut answer = Vec::new();
        stream.read_to_end(&mut answer).await.unwrap();
        let text = String::from_utf8_lossy(&answer).into_owned();
        let (head, body) = text.split_once("\r\n\r\n").unwrap();
        (head.to_ascii_lowercase(), body.to_owned())
    }

    async fn start(app: Option<App>) -> u16 {
        let dir = tempfile::tempdir().unwrap();
        let (store, rooms) = Store::open(dir.path(), now()).unwrap();
        let secret = LocalSecret::open(dir.path()).unwrap();
        // The folder must outlive the relay that runs on after this returns.
        std::mem::forget(dir);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let origins = vec!["https://phone.example".to_owned()];
        let mut relay = Relay::new(store, rooms, origins, port, secret);
        relay.app = app;
        tokio::task::spawn_local(serve(
            listener,
            Rc::new(RefCell::new(relay)),
            std::future::pending(),
        ));
        port
    }

    fn get(path: &str, extra: &str) -> String {
        format!(
            "GET {path} HTTP/1.1\r\nhost: machine.tailnet.ts.net\r\nconnection: close\r\n{extra}\r\n"
        )
    }

    #[tokio::test]
    async fn serves_the_app_beside_its_api_with_the_api_first() {
        LocalSet::new()
            .run_until(async {
                let port = start(App::from(app::tests::SAMPLE)).await;
                let index = std::str::from_utf8(app::tests::SAMPLE[4].1).unwrap();
                for path in ["/", "/settings", "/s/abc"] {
                    let (head, body) = fetch(port, &get(path, "")).await;
                    assert!(head.starts_with("http/1.1 200 ok"), "{path}");
                    assert!(head.contains("content-type: text/html; charset=utf-8"));
                    assert!(head.contains("cache-control: no-cache"));
                    assert!(head.contains("content-security-policy: default-src 'self'"));
                    assert!(head.contains("x-content-type-options: nosniff"));
                    assert_eq!(body, index, "{path}");
                }
                let (head, body) = fetch(port, &get("/assets/index-AbC123.js", "")).await;
                assert!(head.contains("cache-control: public, max-age=31536000, immutable"));
                assert!(head.contains("content-type: text/javascript; charset=utf-8"));
                assert_eq!(body, "console.log(1)");
                let (head, body) = fetch(port, &get("/assets/missing.js", "")).await;
                assert!(head.starts_with("http/1.1 404"));
                assert_eq!(body, "Not found");
                let head_only = "HEAD / HTTP/1.1\r\nhost: a\r\nconnection: close\r\n\r\n";
                let (head, body) = fetch(port, head_only).await;
                assert!(head.starts_with("http/1.1 200 ok"));
                assert!(head.contains(&format!("content-length: {}", index.len())));
                assert_eq!(body, "");
                // The API keeps its paths and its JSON.
                let (head, body) = fetch(port, &get("/v1/info", "")).await;
                assert!(head.contains("content-type: application/json"));
                let info: Value = serde_json::from_str(&body).unwrap();
                assert_eq!(info["app"], json!({"version": "1.2.3", "build": "abc1234"}));
                assert_eq!(info["origins"], json!(["https://phone.example"]));
                let (head, body) = fetch(port, &get("/v1/nothing", "")).await;
                assert!(head.starts_with("http/1.1 404"));
                assert_eq!(body, r#"{"error":"not-found"}"#);
                let post =
                    "POST / HTTP/1.1\r\nhost: a\r\nconnection: close\r\ncontent-length: 0\r\n\r\n";
                assert_eq!(fetch(port, post).await.1, r#"{"error":"not-found"}"#);
            })
            .await;
    }

    #[tokio::test]
    async fn lets_in_its_own_address_only_when_it_serves_the_app() {
        LocalSet::new()
            .run_until(async {
                let preflight = |origin: &str, extra: &str| {
                    format!(
                        "OPTIONS /v1/rooms HTTP/1.1\r\nhost: machine.tailnet.ts.net\r\nconnection: close\r\norigin: {origin}\r\n{extra}\r\n"
                    )
                };
                let with_app = start(App::from(app::tests::SAMPLE)).await;
                for (origin, extra) in [
                    ("https://machine.tailnet.ts.net", ""),
                    ("https://phone.example", ""),
                    ("https://relay.example.com", "x-forwarded-host: relay.example.com\r\n"),
                ] {
                    let (head, _) = fetch(with_app, &preflight(origin, extra)).await;
                    assert!(head.starts_with("http/1.1 204"), "{origin}");
                    assert!(head.contains(&format!("access-control-allow-origin: {origin}")));
                }
                let (head, body) = fetch(with_app, &preflight("https://other.example", "")).await;
                assert!(head.starts_with("http/1.1 403"));
                assert_eq!(body, r#"{"error":"origin-refused"}"#);

                let without = start(None).await;
                let (head, _) = fetch(without, &preflight("https://machine.tailnet.ts.net", "")).await;
                assert!(head.starts_with("http/1.1 403"));
                let (head, body) = fetch(without, &get("/", "")).await;
                assert!(head.starts_with("http/1.1 200 ok"));
                assert!(body.contains("This is an Afar relay. It is working."));
                assert_eq!(
                    fetch(without, &get("/settings", "")).await.1,
                    r#"{"error":"not-found"}"#
                );
                let info: Value =
                    serde_json::from_str(&fetch(without, &get("/v1/info", "")).await.1).unwrap();
                assert!(info.get("app").is_none());
                assert_eq!(info["keyRequired"], json!(false));
            })
            .await;
    }

    /// One request with a body on its own connection, read to the end.
    fn request(method: &str, path: &str, port: u16, extra: &str, body: &str) -> String {
        format!(
            "{method} {path} HTTP/1.1\r\nhost: 127.0.0.1:{port}\r\nconnection: close\r\ncontent-length: {}\r\n{extra}\r\n{body}",
            body.len()
        )
    }

    #[tokio::test]
    async fn with_an_access_key_only_its_holder_makes_a_room_and_members_need_none() {
        use crate::relay::{
            access::AccessKey,
            wire::{from_hex, hex, sha256},
        };
        LocalSet::new()
            .run_until(async {
                let dir = tempfile::tempdir().unwrap();
                let (store, rooms) = Store::open(dir.path(), now()).unwrap();
                let secret = LocalSecret::open(dir.path()).unwrap();
                let local = std::fs::read_to_string(dir.path().join("local-secret")).unwrap();
                let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
                let port = listener.local_addr().unwrap().port();
                let mut relay = Relay::new(store, rooms, Vec::new(), port, secret);
                relay.access_key = AccessKey::new("team-key-0123456789");
                tokio::task::spawn_local(serve(
                    listener,
                    Rc::new(RefCell::new(relay)),
                    std::future::pending(),
                ));
                let (computer, phone) = ("01".repeat(32), "02".repeat(32));
                let hashed = |token: &str| hex(&sha256(&from_hex(token).unwrap()));
                let room = format!(r#"{{"computerTokenHash":"{}"}}"#, hashed(&computer));
                let create = |key: &str| {
                    let extra = format!("x-afar-local-secret: {local}\r\n{key}");
                    request("POST", "/v1/rooms", port, &extra, &room)
                };
                let (head, body) = fetch(port, &create("")).await;
                assert!(head.starts_with("http/1.1 401"));
                assert_eq!(body, r#"{"error":"relay-key-required"}"#);
                let wrong = "authorization: Bearer team-key-wrong\r\n";
                assert_eq!(
                    fetch(port, &create(wrong)).await.1,
                    r#"{"error":"relay-key-wrong"}"#
                );
                // The key never stands in for the local secret.
                let right = "authorization: Bearer team-key-0123456789\r\n";
                let alone = request("POST", "/v1/rooms", port, right, &room);
                assert_eq!(fetch(port, &alone).await.1, r#"{"error":"local-only"}"#);
                let (head, body) = fetch(port, &create(right)).await;
                assert!(head.starts_with("http/1.1 201"), "{body}");
                let id = serde_json::from_str::<Value>(&body).unwrap()["room"]
                    .as_str()
                    .unwrap()
                    .to_owned();
                let base = format!("/v1/rooms/{id}");
                // Members, pairing and polls go with the room's own tokens and never the key.
                let member = |who: &str, token: &str| {
                    format!("x-afar-id: {who}\r\nauthorization: Bearer {token}\r\n")
                };
                let device = format!(
                    r#"{{"deviceId":"phone","deviceTokenHash":"{}"}}"#,
                    hashed(&phone)
                );
                let ticket = format!(r#"{{"ticketId":"t-1","expiresAt":{}}}"#, now() + 60_000);
                let by_computer = member("computer", &computer);
                for (path, body) in [
                    (format!("{base}/devices"), device),
                    (format!("{base}/tickets"), ticket),
                ] {
                    let (head, _) =
                        fetch(port, &request("POST", &path, port, &by_computer, &body)).await;
                    assert!(head.starts_with("http/1.1 201"), "{path}");
                }
                let hello = request(
                    "POST",
                    "/v1/tickets/t-1/hello",
                    port,
                    "",
                    r#"{"sealed":"hello"}"#,
                );
                assert!(fetch(port, &hello).await.0.starts_with("http/1.1 201"));
                let poll = request(
                    "GET",
                    &format!("{base}/poll"),
                    port,
                    &member("phone", &phone),
                    "",
                );
                let (head, body) = fetch(port, &poll).await;
                assert!(head.starts_with("http/1.1 200"), "{body}");
                let info: Value =
                    serde_json::from_str(&fetch(port, &get("/v1/info", "")).await.1).unwrap();
                assert_eq!(info["keyRequired"], json!(true));
                assert!(!info.to_string().contains("team-key"));
            })
            .await;
    }

    /// A team relay on a fresh folder: rooms from anyone within `per_hour` an
    /// hour per address, proxies to trust, and the access key if any.
    async fn start_team(per_hour: u32, trusted: &[&str], key: Option<&str>) -> u16 {
        use crate::relay::{access::AccessKey, limits::Limits};
        let dir = tempfile::tempdir().unwrap();
        let (store, rooms) = Store::open(dir.path(), now()).unwrap();
        let secret = LocalSecret::open(dir.path()).unwrap();
        std::mem::forget(dir);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let mut relay = Relay::new(store, rooms, Vec::new(), port, secret);
        relay.team = true;
        relay.caps.rooms = 3;
        relay.limits = Limits::new(per_hour, key.is_some());
        relay.access_key = key.and_then(AccessKey::new);
        relay.trusted_proxies = trusted.iter().map(|a| a.parse().unwrap()).collect();
        tokio::task::spawn_local(serve(
            listener,
            Rc::new(RefCell::new(relay)),
            std::future::pending(),
        ));
        port
    }

    fn create(port: u16, extra: &str) -> String {
        let body = format!(r#"{{"computerTokenHash":"{}"}}"#, "A".repeat(43));
        // A name other than the loopback port: as a computer elsewhere reaches it.
        format!(
            "POST /v1/rooms HTTP/1.1\r\nhost: relay.example.com:{port}\r\nconnection: close\r\ncontent-length: {}\r\n{extra}\r\n{body}",
            body.len()
        )
    }

    #[tokio::test]
    async fn a_team_relay_takes_rooms_from_elsewhere_within_its_limits() {
        LocalSet::new()
            .run_until(async {
                let port = start_team(2, &[], None).await;
                let status = |answer: (String, String)| answer.0.lines().next().unwrap().to_owned();
                for _ in 0..2 {
                    assert_eq!(
                        status(fetch(port, &create(port, "")).await),
                        "http/1.1 201 created"
                    );
                }
                let (head, body) = fetch(port, &create(port, "")).await;
                assert!(head.starts_with("http/1.1 429"), "{head}");
                assert_eq!(body, r#"{"error":"rate-limited"}"#);
                // X-Forwarded-For from an untrusted peer changes nothing.
                let spoofed = create(port, "x-forwarded-for: 203.0.113.9\r\n");
                assert!(fetch(port, &spoofed).await.0.starts_with("http/1.1 429"));
                let health: Value =
                    serde_json::from_str(&fetch(port, &get("/v1/health", "")).await.1).unwrap();
                assert_eq!(health["ok"], json!(true));
                assert_eq!(
                    (health["rooms"].clone(), health["maxRooms"].clone()),
                    (json!(2), json!(3))
                );
                assert!(health["connections"].as_u64().unwrap() >= 1);
            })
            .await;
    }

    #[tokio::test]
    async fn behind_a_trusted_proxy_each_client_counts_on_its_own_up_to_the_room_cap() {
        LocalSet::new()
            .run_until(async {
                let port = start_team(1, &["127.0.0.1"], None).await;
                let from = |client: &str| create(port, &format!("x-forwarded-for: {client}\r\n"));
                assert!(
                    fetch(port, &from("203.0.113.1"))
                        .await
                        .0
                        .starts_with("http/1.1 201")
                );
                assert!(
                    fetch(port, &from("203.0.113.1"))
                        .await
                        .0
                        .starts_with("http/1.1 429")
                );
                // One IPv6 host is its /64.
                assert!(
                    fetch(port, &from("2001:db8::1"))
                        .await
                        .0
                        .starts_with("http/1.1 201")
                );
                assert!(
                    fetch(port, &from("2001:db8::2"))
                        .await
                        .0
                        .starts_with("http/1.1 429")
                );
                assert!(
                    fetch(port, &from("203.0.113.2"))
                        .await
                        .0
                        .starts_with("http/1.1 201")
                );
                let (head, body) = fetch(port, &from("203.0.113.3")).await;
                assert!(head.starts_with("http/1.1 409"), "{head}");
                assert_eq!(body, r#"{"error":"room-cap"}"#);
            })
            .await;
    }

    #[tokio::test]
    async fn a_team_relay_with_a_key_asks_it_of_computers_elsewhere() {
        LocalSet::new()
            .run_until(async {
                let port = start_team(600, &[], Some("team-key-0123456789")).await;
                let (head, body) = fetch(port, &create(port, "")).await;
                assert!(head.starts_with("http/1.1 401"));
                assert_eq!(body, r#"{"error":"relay-key-required"}"#);
                let wrong = create(port, "authorization: Bearer nope\r\n");
                assert_eq!(
                    fetch(port, &wrong).await.1,
                    r#"{"error":"relay-key-wrong"}"#
                );
                let right = create(port, "authorization: Bearer team-key-0123456789\r\n");
                assert!(fetch(port, &right).await.0.starts_with("http/1.1 201"));
            })
            .await;
    }
}
