import { appInfo, sameOrigin, serveApp, type AppInfo } from "./app"
import type { Attempt } from "./budget"
import { cors, listedOrigin, secureOrigin } from "./cors"
import { meter, type Env } from "./env"
import { home } from "./home"
import { body, failure, hashBytes, json, requireValue } from "./http"
import { isMetered, roomsPerHour } from "./load"
import { monthEgress } from "./turn"
import { version } from "../package.json"

export { Room } from "./room"
export { Budget } from "./budget"

function clientAddress(request: Request) {
  const edge = request.headers.get("CF-Connecting-IP")
  if (edge) return edge
  // Bare workerd supplies the TCP peer including its port, and strips the edge header.
  const peer = request.cf?.clientIp
  if (typeof peer !== "string") return "local"
  return /^\[([^\]]+)\]:\d+$/.exec(peer)?.[1] ?? /^(\d[\d.]*):\d+$/.exec(peer)?.[1] ?? peer
}

// One IPv6 host usually holds a whole /64, so the /64 counts as one address.
function sourceKey(address: string) {
  if (!address.includes(":") || address.includes(".")) return address
  const [head, tail] = address.toLowerCase().split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
  return groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(":") + "::/64"
}

// Attempts per source address in fixed UTC windows, refused ones included. A real
// computer creates its room once, and a TURN fetch precedes each call setup. With
// an access key, a team behind one office address makes and pairs more.
function limits(env: Env) {
  const keyed = accessKey(env) !== undefined
  return {
    hello: { windowMs: 60_000, hits: keyed ? 120 : 12 },
    room: { windowMs: 3_600_000, hits: roomsPerHour(env.RELAY_ROOMS_PER_HOUR, keyed) },
    turn: { windowMs: 60_000, hits: 12 }
  }
}

/** One attempt to count, or null when its limit is off. */
async function attempt(request: Request, env: Env, scope: "hello" | "room" | "turn"): Promise<Attempt | null> {
  const { windowMs, hits } = limits(env)[scope]
  if (!hits) return null
  const window = Math.floor(Date.now() / windowMs)
  const key = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    scope + "/" + window + "/" + sourceKey(clientAddress(request))))
  return { key, lastMinute: Math.floor(((window + 1) * windowMs - 1) / 60_000), hits }
}

/** What the meter answers when nothing is counted and no ticket is looked up. */
const UNMETERED = { busy: false, load: "ok", share: "ok", limited: false, room: null } as const

function scopeOf(method: string, pathname: string, ticket: RegExpExecArray | null, roomRoute: RegExpExecArray | null) {
  if (method !== "POST") return null
  if (ticket?.[2] === "hello") return "hello"
  if (pathname === "/v1/rooms") return "room"
  return roomRoute?.[2] === "turn" ? "turn" : null
}

/**
 * What a computer checks before it moves its phones here: that this is an Afar
 * relay, which phone app origins it lets in, whether creating a room needs the
 * relay's access key (never the key), and the app it serves, if any. No
 * storage, no meter.
 */
function info(env: Env, app: AppInfo | null) {
  const origins = (env.ALLOWED_APP_ORIGINS ?? "").split(",").map(entry => entry.trim()).filter(Boolean)
  return json({ afar: 1, version, origins, keyRequired: accessKey(env) !== undefined, ...(app && { app }) })
}

/** The relay's access key; unset, empty or blank, rooms are open to anyone as before. */
function accessKey(env: Env) {
  return env.RELAY_ACCESS_KEY?.trim() || undefined
}

/** The key a room's creator sends as `Authorization: Bearer <key>`, if any. */
function offeredKey(request: Request) {
  const value = request.headers.get("authorization")
  return value && /^bearer ./i.test(value) ? value.slice(7) : undefined
}

/** Both are hashed first, so the comparison takes the same time whatever the offered key's length or content. */
async function isAccessKey(offered: string, key: string) {
  const digest = (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  const [a, b] = await Promise.all([digest(offered), digest(key)])
  return crypto.subtle.timingSafeEqual(a, b)
}

/** A room id the computer brings along when it moves here, so its phones keep theirs; else a new one. */
function roomId(requested: unknown) {
  if (requested === undefined) {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("")
  }
  requireValue(typeof requested === "string" && /^[a-f0-9]{32}$/.test(requested))
  return requested
}

const TICKET_ROUTE = /^\/v1\/tickets\/([\w-]{1,128})\/(hello|reply)$/
const ROOM_ROUTE = /^\/v1\/rooms\/([a-f0-9]{32})\/(ws|devices(?:\/[\w-]{1,128})?|tickets|send|poll|turn)$/

/**
 * Whether the route asks for a member's token or a ticket's one-time id. One
 * phone app pairs with several computers, each with a relay of its own, so
 * these answer the app at any https address: no cookie is ever involved, and a
 * page without the token or the id gets nothing. Making a room and /v1/info
 * stay with the listed origins. core/src/relay/api.rs has the same rule.
 */
const isMemberRoute = (pathname: string) => TICKET_ROUTE.test(pathname) || ROOM_ROUTE.test(pathname)

async function route(request: Request, env: Env, pathname: string) {
  if (pathname === "/v1/info" && request.method === "GET") return info(env, await appInfo(request, env.ASSETS))
  const ticket = TICKET_ROUTE.exec(pathname)
  const roomRoute = ROOM_ROUTE.exec(pathname)
  requireValue(pathname === "/v1/rooms" || ticket || roomRoute, 404, "not-found")
  if (request.method === "OPTIONS" && request.headers.has("Origin")) return new Response(null, { status: 204 })
  const isCreate = pathname === "/v1/rooms" && request.method === "POST"
  const key = isCreate ? accessKey(env) : undefined
  // Without any key a creation is refused before the meter, so a stranger's tries cost this relay's day nothing.
  requireValue(!key || offeredKey(request) !== undefined, 401, "relay-key-required")
  const scope = scopeOf(request.method, pathname, ticket, roomRoute)
  const counted = scope ? await attempt(request, env, scope) : null
  // A relay of your own with no day and no shares asks the single meter object
  // only to count an address or find a ticket's room, not on every send and poll.
  const asked = counted || ticket || isMetered(env)
  const { busy, load, share, limited, room: ticketRoom } = asked
    ? await meter(env).inspect(ticket?.[1] ?? null, counted, roomRoute?.[1] ?? null) : UNMETERED
  // The room scope counts every creation, refused keys included, so guessing a key stops at its hourly limit.
  requireValue(!limited, 429, "rate-limited")
  if (isCreate) {
    requireValue(!key || await isAccessKey(offeredKey(request)!, key), 401, "relay-key-wrong")
    requireValue(!busy, 503, "relay-busy")
    const data = await body(request)
    const hash = hashBytes(data.computerTokenHash)
    const room = roomId(data.room)
    requireValue(await env.ROOMS.getByName(room).initialize(room, hash.buffer), 409, "room-exists")
    return json({ room }, 201)
  }
  const room = ticket ? ticketRoom : roomRoute?.[1]
  requireValue(room, 404, "not-found")
  requireValue(!(busy && roomRoute?.[2] === "tickets" && request.method === "POST"), 503, "relay-busy")
  const response = await env.ROOMS.getByName(room).fetch(request)
  // Every poll says how full the day is, so the computer warns early and pauses
  // live rows first; past the relay's day or this room's share it polls once a minute.
  if (roomRoute?.[2] === "poll" && response.ok) {
    const slow = busy || share === "full"
    return json({ ...await response.json<object>(), load, share, ...(slow && { retryAfter: 60 }) })
  }
  return response
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname !== "/v1" && !pathname.startsWith("/v1/")) {
      if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "not-found" }, 404)
      if (env.ASSETS && await appInfo(request, env.ASSETS)) return serveApp(request, env.ASSETS, pathname)
      return pathname === "/" ? home(request, env.ALLOWED_APP_ORIGINS) : json({ error: "not-found" }, 404)
    }
    const origin = request.headers.get("origin")
    // The app this relay serves calls it from the relay's own address.
    if (origin !== null && !listedOrigin(origin, env.ALLOWED_APP_ORIGINS) && !(isMemberRoute(pathname) && secureOrigin(origin)) &&
      !(sameOrigin(request, origin) && await appInfo(request, env.ASSETS))) {
      return cors(json({ error: "origin-refused" }, 403), null)
    }
    try { return cors(await route(request, env, pathname), origin) }
    catch (e) { return cors(failure(e), origin) }
  },

  async scheduled(event: ScheduledController, env: Env) {
    if (!env.TURN_KEY_API_TOKEN && !env.TURN_ANALYTICS_API_TOKEN) return
    const time = event.scheduledTime
    const bytes = await monthEgress(env, time)
    await meter(env).recordTurnUsage(time, bytes)
  }
} satisfies ExportedHandler<Env>
