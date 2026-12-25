import { SELF } from "cloudflare:test"
import { describe, expect, inject, it } from "vitest"
import { makeAuth, randomAddress, type Auth } from "./fixtures.test-support"
import { HOME_HEADERS } from "./home"

// One script, two relays: this Worker and `afar-core relay serve`, the relay a
// computer runs for itself with no server (docs/no-server.md). Each case is a
// protocol expectation from routes, transport and cors tests that needs no
// Durable Object internals; eviction, expiry and storage are covered by the
// Rust unit tests (core/src/relay). scripts/home-relay.setup.mjs starts the
// Rust relay; without a built afar-core only the Worker half runs.
//
// Relay numbers are checked as the clients use them (web relay-socket.ts, the
// mod's bridge, core transport.rs): each larger than the last, in order, none
// lost or repeated, acknowledged cumulatively. Their exact values are not: the
// Worker reserves them in blocks, so they jump after a room wakes or a refused
// batch, and it streams to a live socket where the Rust relay pages.

declare module "vitest" {
  interface ProvidedContext { homeRelay: string; homeSecret: string }
}

type Init = { method?: string; body?: unknown; auth?: Auth; headers?: Record<string, string> }
type Target = { name: string; fetch: (path: string, init?: RequestInit) => Promise<Response> }
type Frame = { t?: string; rseq: number; envelope?: unknown }
type Receipt = { t: string; from: string; seq: number; rseq: number }

const worker: Target = {
  name: "worker",
  fetch: (path, init = {}) => {
    const headers = new Headers(init.headers)
    if (!headers.has("CF-Connecting-IP")) headers.set("CF-Connecting-IP", randomAddress())
    return SELF.fetch("https://relay.test" + path, { ...init, headers })
  },
}
const home = inject("homeRelay")
const homeSecret = inject("homeSecret")
/** As a program on this computer calls it: with the local secret from the relay's data folder. */
function homeFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set("x-afar-local-secret", homeSecret)
  return fetch(home + path, { ...init, headers })
}
const targets = [worker, ...(home ? [{ name: "home", fetch: homeFetch }] : [])]

function api(target: Target, path: string, init: Init = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", ...init.headers }
  if (init.auth) {
    headers["x-afar-id"] = init.auth.id
    headers.authorization = "Bearer " + init.auth.token
  }
  return target.fetch(path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"), headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

async function setup(target: Target) {
  const computer = await makeAuth("computer")
  const phone = await makeAuth("phone")
  const created = await api(target, "/v1/rooms", { body: { computerTokenHash: computer.hash } })
  expect(created.status).toBe(201)
  const { room } = await created.json<{ room: string }>()
  const base = "/v1/rooms/" + room
  expect((await api(target, base + "/devices", { body: { deviceId: phone.id, deviceTokenHash: phone.hash }, auth: computer })).status).toBe(201)
  return { room, base, computer, phone }
}

function makeEnvelope(room: string, seq: number, to = "phone", ct = "opaque") {
  return { v: 1, room, seq, to, from: to === "computer" ? "phone" : "computer", iv: "opaque-iv", ct }
}

async function socketAt(target: Target, base: string) {
  const response = await target.fetch(base + "/ws", { headers: { upgrade: "websocket" } })
  expect(response.status).toBe(101)
  const socket = response.webSocket!
  socket.accept()
  return socket
}

const message = (socket: WebSocket) => new Promise<Frame>(resolve => {
  socket.addEventListener("message", event => resolve(JSON.parse(String(event.data))), { once: true })
})

const closed = (socket: WebSocket) => new Promise<CloseEvent>(resolve => {
  socket.addEventListener("close", resolve, { once: true })
})

function messages(socket: WebSocket, count: number) {
  return new Promise<Frame[]>(resolve => {
    const frames: Frame[] = []
    const collect = (event: MessageEvent) => {
      frames.push(JSON.parse(String(event.data)))
      if (frames.length === count) {
        socket.removeEventListener("message", collect)
        resolve(frames)
      }
    }
    socket.addEventListener("message", collect)
  })
}

async function authenticate(socket: WebSocket, member: Auth) {
  const ready = message(socket)
  socket.send(JSON.stringify({ t: "auth", id: member.id, token: member.token }))
  expect(await ready).toEqual({ t: "ready" })
}

const ticketId = () => crypto.randomUUID()
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** What a client's cursor needs: positive relay numbers, each larger than the one before. */
function expectIncreasing(rseqs: number[]) {
  rseqs.forEach((rseq, i) => expect(rseq).toBeGreaterThan(i ? rseqs[i - 1]! : 0))
}
const empty = { notices: [], messages: [], load: "ok", share: "ok" }

describe.each(targets)("$name relay", target => {
  it("says it is an Afar relay and which phone app origins it lets in", async () => {
    const info = await (await api(target, "/v1/info")).json<{ afar: number; origins: string[]; version: string }>()
    expect(info).toMatchObject({ afar: 1, origins: ["https://phone.example", "https://second.example"] })
    expect(typeof info.version).toBe("string")
  })

  it("routes one anonymous hello to its room and keeps the sealed reply for the phone", async () => {
    const { base, computer, phone } = await setup(target)
    const other = await setup(target)
    const key = ticketId()
    const ticket = { ticketId: key, expiresAt: Date.now() + 90_000 }
    expect((await api(target, base + "/tickets", { body: ticket, auth: phone })).status).toBe(403)
    expect((await api(target, base + "/tickets", { body: ticket, auth: computer })).status).toBe(201)
    expect((await api(target, other.base + "/tickets", { body: ticket, auth: other.computer })).status).toBe(409)
    const path = "/v1/tickets/" + key
    expect(await (await api(target, path + "/reply")).json()).toEqual({ sealed: null })
    expect((await api(target, path + "/reply", { body: { sealed: "reply" }, auth: computer })).status).toBe(409)
    const pending = api(target, base + "/poll?wait=3", { auth: computer })
    expect((await api(target, path + "/hello", { body: { sealed: "hello-ct" } })).status).toBe(201)
    expect((await api(target, path + "/hello", { body: { sealed: "second" } })).status).toBe(409)
    expect(await (await pending).json()).toMatchObject({ messages: [{ t: "hello", ticketId: key, sealed: "hello-ct" }] })
    const waiting = api(target, path + "/reply?wait=3")
    expect((await api(target, path + "/reply", { body: { sealed: "reply" } })).status).toBe(401)
    expect((await api(target, path + "/reply", { body: { sealed: "reply" }, auth: phone })).status).toBe(403)
    expect((await api(target, path + "/reply", { body: { sealed: "reply" }, auth: other.computer })).status).toBe(401)
    expect((await api(target, path + "/reply", { body: { sealed: "reply-ct" }, auth: computer })).status).toBe(200)
    expect(await (await waiting).json()).toEqual({ sealed: "reply-ct" })
    expect(await (await api(target, path + "/reply?wait=3")).json()).toEqual({ sealed: "reply-ct" })
    expect((await api(target, path + "/hello", { body: { sealed: "late" } })).status).toBe(404)
    // Reading the reply freed its slot, and took the hello out of the computer's inbox.
    for (const value of [ticketId(), ticketId(), ticketId()]) {
      expect((await api(target, base + "/tickets", { body: { ticketId: value, expiresAt: Date.now() + 60_000 }, auth: computer })).status).toBe(201)
    }
    expect(await (await api(target, base + "/poll", { auth: computer })).json()).toEqual(empty)
  })

  it("enforces ticket expiry bounds, the open-ticket cap, wait bounds and the hello byte limit", async () => {
    const { base, computer } = await setup(target)
    const open = (key: string, expiresAt: number) => api(target, base + "/tickets", { body: { ticketId: key, expiresAt }, auth: computer })
    expect((await open(ticketId(), Date.now() - 1)).status).toBe(400)
    expect((await open(ticketId(), Date.now() + 721_000)).status).toBe(400)
    const key = ticketId()
    expect((await open(key, Date.now() + 60_000)).status).toBe(201)
    for (const value of [ticketId(), ticketId()]) expect((await open(value, Date.now() + 600_000)).status).toBe(201)
    expect((await open(ticketId(), Date.now() + 60_000)).status).toBe(409)
    const path = "/v1/tickets/" + key
    expect((await api(target, path + "/reply?wait=26")).status).toBe(400)
    expect((await api(target, path + "/hello", { body: { sealed: "a".repeat(4083) } })).status).toBe(413)
    expect((await api(target, path + "/hello", { body: { sealed: "a b" } })).status).toBe(400)
    expect((await api(target, path + "/hello", { body: { sealed: "a".repeat(4082) } })).status).toBe(201)
    expect((await api(target, "/v1/tickets/" + ticketId() + "/hello", { body: { sealed: "opaque" } })).status).toBe(404)
  })

  it("makes a room from a valid token hash and enforces device permissions and HTTP identity", async () => {
    expect((await api(target, "/v1/rooms", { body: { computerTokenHash: "bad" } })).status).toBe(400)
    expect((await api(target, "/v1/rooms", { body: { computerTokenHash: (await makeAuth("c")).hash, room: "XYZ" } })).status).toBe(400)
    const { base, room, computer, phone } = await setup(target)
    const again = await api(target, "/v1/rooms", { body: { computerTokenHash: (await makeAuth("c")).hash, room } })
    expect([again.status, await again.json()]).toEqual([409, { error: "room-exists" }])
    expect((await api(target, base + "/poll")).status).toBe(401)
    expect((await api(target, base + "/poll", { auth: { id: phone.id, token: computer.token } })).status).toBe(401)
    expect((await api(target, base + "/poll", { auth: phone })).status).toBe(200)
    expect((await api(target, base + "/ws")).status).toBe(426)
    const other = await makeAuth("other")
    const registration = { deviceId: other.id, deviceTokenHash: other.hash }
    expect((await api(target, base + "/devices", { body: registration, auth: phone })).status).toBe(403)
    expect((await api(target, base + "/devices", { body: registration, auth: computer })).status).toBe(201)
    expect((await api(target, base + "/devices", { body: registration, auth: computer })).status).toBe(409)
    expect((await api(target, base + "/devices/" + other.id, { method: "DELETE", auth: phone })).status).toBe(403)
    expect((await api(target, base + "/devices/computer", { method: "DELETE", auth: computer })).status).toBe(403)
    expect((await api(target, base + "/devices/" + other.id, { method: "DELETE", auth: other })).status).toBe(200)
    expect((await api(target, base + "/devices/" + other.id, { method: "DELETE", auth: computer })).status).toBe(404)
    expect((await api(target, base + "/poll", { auth: other })).status).toBe(401)
    expect((await api(target, base + "/send", { body: makeEnvelope(room, 1), auth: phone })).status).toBe(403)
    expect((await api(target, base + "/send", { body: { ...makeEnvelope(room, 1), room: "wrong" }, auth: computer })).status).toBe(400)
    const missing = await api(target, base + "/send", { body: makeEnvelope(room, 1, "missing"), auth: computer })
    expect([missing.status, await missing.json()]).toEqual([404, { error: "unknown-recipient" }])
    expect((await api(target, "/v1/rooms/" + "0".repeat(32) + "/poll", { auth: phone })).status).toBe(404)
  })

  it("delivers retained messages in relay order and shares acknowledgements across HTTP and WebSocket", async () => {
    const { base, room, computer, phone } = await setup(target)
    const queued = []
    for (const envelope of [makeEnvelope(room, 50), makeEnvelope(room, 2)]) {
      const response = await api(target, base + "/send", { body: envelope, auth: computer })
      expect(response.status).toBe(200)
      queued.push({ rseq: (await response.json<{ rseq: number }>()).rseq, envelope })
    }
    expect(queued[1].rseq).toBeGreaterThan(queued[0].rseq)
    expect(await (await api(target, `${base}/poll?after=${queued[0].rseq}`, { auth: phone })).json())
      .toEqual({ ...empty, messages: [queued[1]] })
    expect(await (await api(target, base + "/poll", { auth: computer })).json()).toEqual(empty)
    const socket = await socketAt(target, base)
    try {
      const frames = messages(socket, 3)
      socket.send(JSON.stringify({ t: "auth", ...phone }))
      expect(await frames).toEqual([{ t: "ready" }, ...queued])
      // The Worker streams it to a live socket at once; a relay that pages sends it after the ack.
      const third = makeEnvelope(room, 3)
      const delivered = message(socket)
      const { rseq } = await (await api(target, base + "/send", { body: third, auth: computer })).json<{ rseq: number }>()
      expect(rseq).toBeGreaterThan(queued[1].rseq)
      socket.send(JSON.stringify({ t: "ack", rseq: queued[1].rseq }))
      expect(await delivered).toEqual({ rseq, envelope: third })
      // The ack travels on the socket, so a poll on another connection may overtake it for a moment.
      await expect.poll(async () => (await api(target, base + "/poll", { auth: phone })).json(), { timeout: 3000 })
        .toEqual({ ...empty, messages: [{ rseq, envelope: third }] })
      expect((await api(target, base + "/send", { body: { t: "ack", rseq }, auth: phone })).status).toBe(200)
      expect(await (await api(target, base + "/poll", { auth: phone })).json()).toEqual(empty)
    } finally { socket.close() }
  })

  it("wakes a long poll when a message arrives", async () => {
    const { base, room, computer, phone } = await setup(target)
    const started = Date.now()
    const waiting = api(target, base + "/poll?wait=5", { auth: phone })
    await pause(200)
    const sent = await api(target, base + "/send", { body: makeEnvelope(room, 7), auth: computer })
    expect(sent.status).toBe(200)
    const { rseq } = await sent.json<Receipt>()
    expect(await (await waiting).json()).toMatchObject({ messages: [{ rseq, envelope: { seq: 7 } }] })
    expect(Date.now() - started).toBeLessThan(4000)
  })

  it("closes a socket with bad credentials and revokes an authenticated phone with its queue", async () => {
    const { base, room, computer, phone } = await setup(target)
    const unauthorized = await socketAt(target, base)
    const failure = closed(unauthorized)
    unauthorized.send(JSON.stringify({ t: "auth", id: phone.id, token: computer.token }))
    expect((await failure).code).toBe(1008)
    const socket = await socketAt(target, base)
    await authenticate(socket, phone)
    expect((await api(target, base + "/send", { body: makeEnvelope(room, 1), auth: computer })).status).toBe(200)
    const revoked = closed(socket)
    expect((await api(target, base + "/devices/" + phone.id, { method: "DELETE", auth: computer })).status).toBe(200)
    expect((await revoked).code).toBe(4001)
    expect((await api(target, base + "/poll", { auth: phone })).status).toBe(401)
    // Registered again, the phone finds nothing left from before.
    expect((await api(target, base + "/devices", { body: { deviceId: phone.id, deviceTokenHash: phone.hash }, auth: computer })).status).toBe(201)
    expect(await (await api(target, base + "/poll", { auth: phone })).json()).toEqual(empty)
  })

  it("refuses incomplete and oversized envelopes on HTTP and the socket", async () => {
    const { base, room, computer, phone } = await setup(target)
    const envelope = makeEnvelope(room, 9)
    for (const key of Object.keys(envelope)) {
      const incomplete = Object.fromEntries(Object.entries(envelope).filter(([field]) => field !== key))
      expect((await api(target, base + "/send", { body: incomplete, auth: computer })).ok).toBe(false)
    }
    expect((await api(target, base + "/send", { body: { ...envelope, k: "unknown" }, auth: computer })).status).toBe(400)
    const tooLarge = makeEnvelope(room, 9, phone.id, "é".repeat(132_000))
    expect((await api(target, base + "/send", { body: tooLarge, auth: computer })).status).toBe(413)
    const invalid = await target.fetch(base + "/send", {
      method: "POST", body: "{not json", headers: { authorization: "Bearer " + computer.token, "x-afar-id": computer.id },
    })
    expect([invalid.status, await invalid.json()]).toEqual([400, { error: "invalid-json" }])
    const socket = await socketAt(target, base)
    const rejected = closed(socket)
    socket.send(JSON.stringify(tooLarge))
    expect((await rejected).code).toBe(1009)
    const response = await api(target, base + "/send", { body: { ...envelope, title: "discard me" }, auth: computer })
    expect(response.status).toBe(200)
    const { rseq } = await response.json<Receipt>()
    expect(await (await api(target, base + "/poll", { auth: phone })).json())
      .toEqual({ ...empty, messages: [{ rseq, envelope }] })
  })

  it("receipts each send with a relay number and keeps a recipient's numbers rising after its inbox is emptied", async () => {
    const { base, room, computer, phone } = await setup(target)
    const send = async (to: string, seq: number) =>
      (await api(target, base + "/send", { body: makeEnvelope(room, seq, to), auth: to === "computer" ? phone : computer })).json<Receipt>()
    const first = await send("phone", 1)
    expect(first).toEqual({ t: "stored", from: computer.id, seq: 1, rseq: expect.any(Number) })
    expect(await send("computer", 1)).toEqual({ t: "stored", from: phone.id, seq: 1, rseq: expect.any(Number) })
    expect((await api(target, base + "/send", { body: { t: "ack", rseq: first.rseq }, auth: phone })).ok).toBe(true)
    const next = await send("phone", 2)
    expect(next).toEqual({ t: "stored", from: computer.id, seq: 2, rseq: expect.any(Number) })
    expectIncreasing([first.rseq, next.rseq])
  })

  it("receipts each stored envelope on the sending socket and stores batches all or nothing", async () => {
    const { base, room, computer, phone } = await setup(target)
    const socket = await socketAt(target, base)
    try {
      await authenticate(socket, phone)
      const send = (seq: number) => makeEnvelope(room, seq, computer.id)
      const receipts: Receipt[] = []
      const first = message(socket)
      socket.send(JSON.stringify(send(8)))
      receipts.push(await first as unknown as Receipt)
      const batch = messages(socket, 2)
      socket.send(JSON.stringify([send(9), send(11)]))
      receipts.push(...await batch as unknown as Receipt[])
      const post = (items: unknown[]) => api(target, base + "/send", { body: items, auth: phone })
      expect((await post([send(12), { ...send(13), k: "unknown" }])).status).toBe(400)
      expect((await post([])).status).toBe(400)
      receipts.push(...await (await post([send(14), send(17)])).json<Receipt[]>())
      expect(receipts.map(({ rseq: _, ...rest }) => rest)).toEqual([8, 9, 11, 14, 17].map(seq => ({ t: "stored", from: phone.id, seq })))
      expectIncreasing(receipts.map(receipt => receipt.rseq))
      // The refused batch stored nothing: the computer reads exactly what was receipted, in order.
      const page = await (await api(target, base + "/poll", { auth: computer })).json<{ messages: Frame[] }>()
      expect(page.messages.map(frame => [frame.rseq, (frame.envelope as { seq: number }).seq]))
        .toEqual(receipts.map(receipt => [receipt.rseq, receipt.seq]))
    } finally { socket.close() }
  })

  // The Worker once moved a live socket's cursor past a hello stored while a frame
  // was in flight, so the cumulative ACK deleted it unsent (review, 2026-12-08).
  it("gives a socket that acknowledges what it was given everything stored meanwhile, once each and in order", async () => {
    const { base, room, computer, phone } = await setup(target)
    const key = ticketId()
    expect((await api(target, base + "/tickets", { body: { ticketId: key, expiresAt: Date.now() + 90_000 }, auth: computer })).status).toBe(201)
    const socket = await socketAt(target, base)
    try {
      await authenticate(socket, computer)
      const frames: Frame[] = []
      socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data))))
      const fromPhone = (body: unknown) => api(target, base + "/send", { body, auth: phone })
      expect((await fromPhone(makeEnvelope(room, 1, "computer"))).status).toBe(200)
      await expect.poll(() => frames.length).toBe(1)
      // With that frame not acknowledged yet: a pairing hello, a decision and a message.
      expect((await api(target, "/v1/tickets/" + key + "/hello", { body: { sealed: "hello-ct" } })).status).toBe(201)
      expect((await fromPhone({ ...makeEnvelope(room, 2, "computer"), k: "d" })).status).toBe(200)
      expect((await fromPhone(makeEnvelope(room, 3, "computer"))).status).toBe(200)
      // As the computer does: acknowledge the highest number received, until nothing new comes.
      for (let round = 0; round < 4; round++) {
        socket.send(JSON.stringify({ t: "ack", rseq: Math.max(...frames.map(frame => frame.rseq)) }))
        await pause(100)
      }
      expect(frames.map(frame => frame.t ?? (frame.envelope as { seq: number }).seq)).toEqual([1, "hello", 2, 3])
      expectIncreasing(frames.map(frame => frame.rseq))
      expect(await (await api(target, base + "/poll", { auth: computer })).json()).toEqual(empty)
    } finally { socket.close() }
  })

  it("replaces only the authenticated computer socket", async () => {
    const { base, room, computer, phone } = await setup(target)
    const first = await socketAt(target, base)
    const device = await socketAt(target, base)
    const next = await socketAt(target, base)
    try {
      await authenticate(first, computer)
      await authenticate(device, phone)
      const receipt = message(first)
      const delivered = message(device)
      first.send(JSON.stringify(makeEnvelope(room, 50)))
      // afar-core keeps a live message in memory and answers its sender once
      // the phone acknowledges it (or the disk has it); the Worker answers at once.
      const got = await delivered as unknown as Receipt
      device.send(JSON.stringify({ t: "ack", rseq: got.rseq }))
      const stored = await receipt as unknown as Receipt
      expect(stored).toMatchObject({ t: "stored", seq: 50 })
      expect(got).toMatchObject({ rseq: stored.rseq, envelope: { seq: 50 } })
      const replaced = closed(first)
      await authenticate(next, computer)
      expect(await replaced).toMatchObject({ code: 4002, reason: "replaced" })
      const incoming = message(next)
      device.send(JSON.stringify(makeEnvelope(room, 4, "computer")))
      expect(await incoming).toMatchObject({ envelope: { seq: 4 } })
    } finally { device.close(); next.close() }
  })

  it("keeps a decision envelope's k on delivery", async () => {
    const { base, room, computer, phone } = await setup(target)
    const decision = { ...makeEnvelope(room, 1), k: "d" }
    const sent = await api(target, base + "/send", { body: decision, auth: computer })
    expect(sent.status).toBe(200)
    const { rseq } = await sent.json<Receipt>()
    expect(await (await api(target, base + "/poll", { auth: phone })).json()).toEqual({ ...empty, messages: [{ rseq, envelope: decision }] })
  })

  it("answers exact origins on success, errors and upgrades, and preflights", async () => {
    const { base, phone } = await setup(target)
    for (const origin of ["https://phone.example", "https://second.example"]) {
      const headers = { origin, authorization: "Bearer " + phone.token, "x-afar-id": phone.id }
      const poll = await target.fetch(base + "/poll", { headers })
      expect(poll.status).toBe(200)
      expect(poll.headers.get("access-control-allow-origin")).toBe(origin)
      expect(poll.headers.get("vary")).toContain("Origin")
      const error = await target.fetch(base + "/poll", { headers: { origin } })
      expect(error.status).toBe(401)
      expect(error.headers.get("access-control-allow-origin")).toBe(origin)
      const upgrade = await target.fetch(base + "/ws", { headers: { origin, upgrade: "websocket" } })
      expect(upgrade.status).toBe(101)
      expect(upgrade.headers.get("access-control-allow-origin")).toBe(origin)
      upgrade.webSocket!.accept()
      upgrade.webSocket!.close()
    }
    const preflight = await target.fetch("/v1/rooms", { method: "OPTIONS", headers: {
      origin: "https://phone.example", "access-control-request-method": "POST",
      "access-control-request-headers": "authorization, content-type, x-afar-id",
    } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-methods")?.split(", ")).toEqual(["GET", "POST", "DELETE", "OPTIONS"])
    expect(preflight.headers.get("access-control-allow-headers")).toBe("authorization, content-type, x-afar-id")
    expect(Number(preflight.headers.get("access-control-max-age"))).toBeGreaterThan(0)
    for (const origin of ["null", "https://phone.example.invalid", "http://phone.example", "https://phone.example:8443"]) {
      for (const method of ["OPTIONS", "POST"]) {
        const denied = await target.fetch("/v1/rooms", { method, headers: { origin } })
        expect([denied.status, await denied.json()]).toEqual([403, { error: "origin-refused" }])
        expect(denied.headers.get("access-control-allow-origin")).toBeNull()
        expect(denied.headers.get("vary")).toContain("Origin")
      }
    }
    const native = await api(target, base + "/poll", { auth: phone })
    expect(native.headers.get("access-control-allow-origin")).toBeNull()
  })

  it("answers a member's routes to the app at any https address, and keeps the rest to the listed ones", async () => {
    const { base, phone } = await setup(target)
    const origin = "https://another-computer.example"
    const poll = await target.fetch(base + "/poll?wait=0", { headers: { origin, authorization: "Bearer " + phone.token, "x-afar-id": phone.id } })
    expect([poll.status, poll.headers.get("access-control-allow-origin")]).toEqual([200, origin])
    const stranger = await target.fetch(base + "/poll?wait=0", { headers: { origin } })
    expect([stranger.status, stranger.headers.get("access-control-allow-origin")]).toEqual([401, origin])
    const hello = await target.fetch("/v1/tickets/" + "A".repeat(22) + "/hello", { method: "OPTIONS", headers: {
      origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type",
    } })
    expect([hello.status, hello.headers.get("access-control-allow-origin")]).toEqual([204, origin])
    for (const refused of ["null", "http://another-computer.example", origin + "/"]) {
      expect((await target.fetch(base + "/poll?wait=0", { headers: { origin: refused } })).status, refused).toBe(403)
    }
    for (const path of ["/v1/info", "/v1/rooms", "/v1/nothing"]) {
      expect((await target.fetch(path, { headers: { origin } })).status, path).toBe(403)
    }
  })

  // A relay that serves the phone app (app.test.ts, core/src/relay/app.rs)
  // answers paths outside /v1 with the app instead: the home relay does when
  // its build carries web/dist.
  const servesApp = async () => "app" in await (await api(target, "/v1/info")).json<object>()

  it.each(["/index.html", "/assets/app.js", "/v10/rooms", "/v1/nothing"])("answers JSON 404 for %s", async path => {
    if (!path.startsWith("/v1/") && await servesApp()) return
    const response = await api(target, path)
    expect([response.status, await response.json()]).toEqual([404, { error: "not-found" }])
  })

  it("shows a browser opening its address a static page that says it works, and nothing about its rooms", async () => {
    if (await servesApp()) {
      const response = await target.fetch("/")
      expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"])
      expect(response.headers.get("content-security-policy")).toContain("default-src 'self'")
      expect((await target.fetch("/assets/app.js")).status).toBe(404)
      const posted = await api(target, "/", { body: {} })
      expect([posted.status, await posted.json()]).toEqual([404, { error: "not-found" }])
      return
    }
    const page = async (method: string) => {
      const response = await target.fetch("/", { method })
      expect(response.status).toBe(200)
      for (const [name, value] of Object.entries(HOME_HEADERS)) expect(response.headers.get(name), name).toBe(value)
      expect(response.headers.get("access-control-allow-origin")).toBeNull()
      return response.text()
    }
    const before = await page("GET")
    expect(before).toContain("<title>Afar relay</title>")
    expect(before).toContain("<p>This is an Afar relay. It is working.</p>")
    expect(before).toContain("<p>Phones use it through the Afar app, so there is nothing to do here.</p>")
    expect(before).toContain('<p><a href="https://phone.example">Open the Afar app</a></p>')
    expect(before).not.toMatch(/<script|\bsrc=|url\(|@import/i)
    expect(before).not.toContain(String.fromCharCode(0x2014))
    expect(await page("HEAD")).toBe("")
    await setup(target)
    expect(await page("GET")).toBe(before)
    const posted = await api(target, "/", { body: {} })
    expect([posted.status, await posted.json()]).toEqual([404, { error: "not-found" }])
  })

  it("returns 404 for both retired push routes", async () => {
    const { base, computer, phone } = await setup(target)
    expect((await api(target, base + "/devices/phone/push", { method: "PUT", body: {}, auth: phone })).status).toBe(404)
    expect((await api(target, base + "/push", { body: {}, auth: computer })).status).toBe(404)
  })
})

describe.runIf(home)("home relay only", () => {
  const target = targets[1]!

  it("makes rooms only with the local secret, which no front end in front of the port holds", async () => {
    const { hash } = await makeAuth("computer")
    const body = JSON.stringify({ computerTokenHash: hash })
    for (const secret of [undefined, "", "A".repeat(43), homeSecret + "x"]) {
      const headers: Record<string, string> = { "content-type": "application/json" }
      if (secret !== undefined) headers["x-afar-local-secret"] = secret
      const response = await fetch(home + "/v1/rooms", { method: "POST", headers, body })
      expect([response.status, await response.json()], String(secret)).toEqual([403, { error: "local-only" }])
    }
  })

  it("makes rooms only for a program on this computer, never through Funnel or another proxy", async () => {
    const { hash } = await makeAuth("computer")
    // workerd drops CF-Connecting-IP from its own requests; the Rust tests cover that one.
    for (const header of ["x-forwarded-for", "x-forwarded-host", "forwarded", "tailscale-funnel-request"]) {
      const response = await api(target, "/v1/rooms", { body: { computerTokenHash: hash }, headers: { [header]: "203.0.113.7" } })
      expect([response.status, await response.json()], header).toEqual([403, { error: "local-only" }])
    }
    const { base, phone } = await setup(target)
    // Everything else answers the same through a proxy, as the phone reaches it.
    const proxied = await api(target, base + "/poll", { auth: phone, headers: { "x-forwarded-for": "203.0.113.7" } })
    expect(proxied.status).toBe(200)
  })

  it("has no TURN service and says so like a Worker without one", async () => {
    const { base, computer } = await setup(target)
    const response = await api(target, base + "/turn", { method: "POST", body: {}, auth: computer })
    expect([response.status, await response.json()]).toEqual([503, { error: "turn-unavailable" }])
  })
})
