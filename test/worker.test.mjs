// The Worker in Cloudflare's own runtime (workerd), with a stand-in for GitHub and a throwaway key: npm test
import assert from "node:assert/strict"
import crypto from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { after, before, test } from "node:test"
import { unstable_startWorker } from "wrangler"

const root = path.resolve(import.meta.dirname, "..")
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519")
const KEY = `ed25519:${publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64")}`
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex")

// What GitHub has, by path; `down` makes it fail
const repo = {}
let down = false
let asked = 0
const github = http.createServer((req, res) => {
  asked++
  const body = repo[decodeURIComponent(req.url.slice(1))]
  res.writeHead(down ? 500 : body === undefined ? 404 : 200)
  res.end(down ? "" : body)
})
function publish(versions, generated) {
  const files = (v) => ({ "README.md": `Version ${v}\n`, "skills/a-b/SKILL.md": `Skill ${v}\n` })
  const list = JSON.stringify({ schema: 1, registry: { id: "community", title: "Community packs" }, generated, packs: versions.length ? [{ id: "acme.notes", versions: versions.map((v) => ({ version: v, files: Object.entries(files(v)).map(([p, t]) => ({ path: p, size: t.length, sha256: sha(t) })) })) }] : [] })
  for (const v of versions) for (const [p, t] of Object.entries(files(v))) repo[`packs/acme.notes/${v}/${p}`] = t
  return { "index.json": list, "index.sig": crypto.sign(null, Buffer.from(list), privateKey).toString("base64") + "\n" }
}

const start = (assets) =>
  unstable_startWorker({ config: assets,
    dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: "none" },
  })
const dirs = []
function site(deployed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "community-"))
  dirs.push(dir)
  fs.mkdirSync(path.join(dir, "public/community"), { recursive: true })
  for (const [name, text] of Object.entries(deployed)) fs.writeFileSync(path.join(dir, "public/community", name), text)
  fs.writeFileSync(path.join(dir, "wrangler.json"), JSON.stringify({ name: "test", main: path.join(root, "src/worker.js"), compatibility_date: "2026-12-01", assets: { directory: "./public", binding: "ASSETS", run_worker_first: true }, vars: { SOURCE: `http://127.0.0.1:${github.address().port}`, KEY, FRESH: 0.2 } }))
  return path.join(dir, "wrangler.json")
}
let worker
const get = async (name, init) => {
  const res = await worker.fetch(`http://packs.test/community/${name}`, init)
  return { status: res.status, headers: res.headers, text: await res.text() }
}
const stale = () => new Promise((r) => setTimeout(r, 300))

before(async () => {
  await new Promise((r) => github.listen(0, "127.0.0.1", r))
  worker = await start(site(publish([], "2026-01-01T00:00:00Z")))
})
after(async () => {
  await worker?.dispose()
  github.close()
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
})

test("GitHub down from the start: the deployed copy", async () => {
  down = true
  assert.deepEqual(JSON.parse((await get("index.json")).text).packs, [])
  down = false
})

test("a pack published on GitHub shows without a deploy", async () => {
  Object.assign(repo, publish(["1.0.0"], "2026-01-02T00:00:00Z"))
  await stale()
  const list = await get("index.json")
  assert.equal(JSON.parse(list.text).packs[0].id, "acme.notes")
  assert.equal((await get("index.sig")).text, repo["index.sig"])
  assert.equal(list.headers.get("cache-control"), "no-cache")
  assert.equal(list.headers.get("access-control-allow-origin"), "*")
  assert.equal((await get("index.json", { headers: { "If-None-Match": `W/${list.headers.get("etag")}` } })).status, 304)
  const file = await get("packs/acme.notes/1.0.0/skills/a-b/SKILL.md")
  assert.equal(file.text, "Skill 1.0.0\n")
  assert.match(file.headers.get("cache-control"), /immutable/)
})

test("many people asking doesn't mean asking GitHub many times", async () => {
  await stale()
  await get("index.json")
  const at = asked
  for (let i = 0; i < 5; i++) await get("packs/acme.notes/1.0.0/skills/a-b/SKILL.md")
  assert.ok(asked - at <= 2, `asked ${asked - at} times`)
})

test("a list that isn't signed with the key isn't served", async () => {
  const good = repo["index.json"]
  repo["index.json"] = good.replace("acme.notes", "evil.notes").replace("2026-01-02", "2026-01-03")
  await stale()
  assert.equal(JSON.parse((await get("index.json")).text).packs[0].id, "acme.notes")
  repo["index.json"] = good
})

test("a changed file, and one that isn't in the list, aren't served", async () => {
  repo["packs/acme.notes/1.0.0/README.md"] = "Something else\n"
  assert.equal((await get("packs/acme.notes/1.0.0/README.md")).status, 503)
  repo["packs/acme.notes/1.0.0/README.md"] = "Version 1.0.0\n"
  assert.equal((await get("packs/acme.notes/1.0.0/README.md")).text, "Version 1.0.0\n")
  repo["packs/acme.notes/1.0.0/extra.md"] = "x"
  for (const name of ["packs/acme.notes/1.0.0/extra.md", "packs/acme.notes/9.9.9/README.md", "packs/acme.notes/1.0.0/..%2f..%2findex.json", "publishers.json", ".cache/list", "%"]) assert.equal((await get(name)).status, 404, name)
  assert.equal((await get("index.json", { method: "POST" })).status, 405)
})

test("an older list from GitHub doesn't replace a newer one, and GitHub down keeps the last", async () => {
  const older = { ...repo }
  Object.assign(repo, publish(["1.0.0", "1.1.0"], "2026-01-05T00:00:00Z"))
  await stale()
  const count = async () => JSON.parse((await get("index.json")).text).packs[0].versions.length
  assert.equal(await count(), 2)
  Object.assign(repo, { "index.json": older["index.json"], "index.sig": older["index.sig"] })
  await stale()
  assert.equal(await count(), 2)
  down = true
  await stale()
  assert.equal(await count(), 2)
  down = false
})
