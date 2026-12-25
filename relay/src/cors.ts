const methods = "GET, POST, DELETE, OPTIONS"
const headers = "authorization, content-type, x-afar-id"

/** A host name of letters, digits, dots and hyphens, or an IPv6 address in brackets, as core/src/relay/mod.rs takes it. */
const HOST = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/

export function listedOrigin(origin: string, configured = "") {
  // Compare serialized HTTP(S) origins exactly. Wildcards, opaque origins and hosts with other characters never match.
  try {
    const url = new URL(origin)
    return /^https?:$/.test(url.protocol) && HOST.test(url.hostname) && url.origin === origin &&
      configured.split(",").some(entry => entry.trim() === origin)
  } catch { return false }
}

/** An https origin as a browser serializes it: the phone app at any address, never `null` or a plain-http page. */
export function secureOrigin(origin: string) {
  return origin.startsWith("https://") && listedOrigin(origin, origin)
}

export function cors(response: Response, origin: string | null) {
  const outgoing = new Response(response.body, {
    status: response.status, statusText: response.statusText, headers: response.headers, webSocket: response.webSocket
  })
  outgoing.headers.append("vary", "Origin")
  if (origin) {
    outgoing.headers.set("access-control-allow-origin", origin)
    outgoing.headers.set("access-control-allow-methods", methods)
    outgoing.headers.set("access-control-allow-headers", headers)
    outgoing.headers.set("access-control-max-age", "600")
  }
  return outgoing
}
