// packs.skyforgeai.app/community/*: reads the packs from this repo's main branch when someone asks, so a new
// pack needs no deploy. People only ever see packs.skyforgeai.app; GitHub is asked now and then, not by each of them.
//
// Only what a maintainer signed is served: the list must match its signature, and a file must be the one the list
// describes. When GitHub can't be reached or has something wrong, the last good copy stays, then the one deployed
// with this Worker (public/).
const FRESH = 60 // seconds before GitHub is asked again (env.FRESH in test/worker.test.mjs)
const KEEP = 60 * 60 * 24 * 30
const MAX_LIST = 5 * 1024 * 1024
const COMMON = { "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" }
const TYPES = { json: "application/json; charset=utf-8", md: "text/markdown; charset=utf-8", sig: "text/plain; charset=utf-8" }

const bytes = (base64) => Uint8Array.from(atob(base64.trim()), (c) => c.charCodeAt(0))
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("")
const sha256 = async (data) => hex(await crypto.subtle.digest("SHA-256", data))

async function signed(list, sig, key) {
  try {
    const at = await crypto.subtle.importKey("raw", bytes(key.replace("ed25519:", "")), "Ed25519", false, ["verify"])
    return await crypto.subtle.verify("Ed25519", at, bytes(sig), new TextEncoder().encode(list))
  } catch {
    return false
  }
}

async function github(env, path) {
  const res = await fetch(`${env.SOURCE}/${path.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { "User-Agent": "packs.skyforgeai.app" },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`)
  return res.arrayBuffer()
}

/** The list and its signature, always as a pair that belongs together. */
async function read(env, get) {
  const [list, sig] = (await Promise.all([get("index.json"), get("index.sig")])).map((b) => new TextDecoder().decode(b))
  if (list.length > MAX_LIST || !(await signed(list, sig, env.KEY))) throw new Error("the list doesn't match its signature")
  return { list, sig, at: Date.now() }
}

const place = (origin, what) => new Request(`${origin}/community/.cache/${what}`)

async function pair(env, ctx, origin) {
  const cache = caches.default
  const kept = await (await cache.match(place(origin, "list")))?.json()
  if (kept && Date.now() - kept.at < (env.FRESH ?? FRESH) * 1000) return kept
  const keep = (value) => ctx.waitUntil(cache.put(place(origin, "list"), new Response(JSON.stringify(value), { headers: { "Cache-Control": `public, max-age=${KEEP}` } })))
  try {
    const next = await read(env, (name) => github(env, name))
    // Never back to an older list: GitHub's own copies can be a few minutes apart
    const older = kept && JSON.parse(next.list).generated < JSON.parse(kept.list).generated
    const use = older ? { ...kept, at: Date.now() } : next
    keep(use)
    return use
  } catch (err) {
    console.warn(String(err))
    const last = kept ?? (await read(env, async (name) => (await deployed(env, origin, name)).arrayBuffer()))
    const use = { ...last, at: Date.now() }
    keep(use)
    return use
  }
}

const deployed = (env, origin, name) => env.ASSETS.fetch(new Request(`${origin}/community/${name}`))

function answer(request, body, name, cacheControl, etag) {
  const headers = { ...COMMON, "Content-Type": TYPES[name.split(".").pop()] ?? "text/plain; charset=utf-8", "Cache-Control": cacheControl, ETag: `"${etag}"` }
  const known = (request.headers.get("If-None-Match") ?? "").split(",").map((t) => t.trim().replace(/^W\//, ""))
  if (known.includes(`"${etag}"`)) return new Response(null, { status: 304, headers })
  return new Response(request.method === "HEAD" ? null : body, { headers })
}

async function file(request, env, ctx, origin, name) {
  const [, id, version, path] = /^packs\/([^/]+)\/([^/]+)\/(.+)$/.exec(name) ?? []
  const { list } = await pair(env, ctx, origin)
  const entry = JSON.parse(list).packs.find((p) => p.id === id)?.versions.find((v) => v.version === version)?.files.find((f) => f.path === path)
  if (!entry) return new Response("Not in the list of community packs.\n", { status: 404, headers: COMMON })

  const always = `public, max-age=${KEEP * 12}, immutable`
  const at = place(origin, `file/${entry.sha256}`)
  const kept = await caches.default.match(at)
  if (kept) return answer(request, await kept.arrayBuffer(), name, always, entry.sha256)
  for (const from of [() => github(env, name), async () => (await deployed(env, origin, name)).arrayBuffer()]) {
    const body = await from().catch(() => undefined)
    if (!body || (await sha256(body)) !== entry.sha256) continue
    ctx.waitUntil(caches.default.put(at, new Response(body.slice(0), { headers: { "Cache-Control": `public, max-age=${KEEP}` } })))
    return answer(request, body, name, always, entry.sha256)
  }
  return new Response("This file can't be read right now. Try again in a few minutes.\n", { status: 503, headers: { ...COMMON, "Retry-After": "120", "Cache-Control": "no-store" } })
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Only GET.\n", { status: 405, headers: { ...COMMON, Allow: "GET, HEAD" } })
    const { origin, pathname } = new URL(request.url)
    let name
    try {
      name = decodeURIComponent(pathname).replace(/^\/community\//, "")
    } catch {
      return new Response("Not found.\n", { status: 404, headers: COMMON })
    }
    try {
      if (name === "index.json" || name === "index.sig") {
        const { list, sig } = await pair(env, ctx, origin)
        const body = name === "index.json" ? list : sig
        return answer(request, body, name, "no-cache", await sha256(new TextEncoder().encode(body)))
      }
      if (name.startsWith("packs/")) return await file(request, env, ctx, origin, name)
      return new Response("Not found.\n", { status: 404, headers: COMMON })
    } catch (err) {
      console.error(String(err))
      return new Response("The list of community packs can't be read right now. Try again in a few minutes.\n", { status: 503, headers: { ...COMMON, "Retry-After": "120", "Cache-Control": "no-store" } })
    }
  },
}
