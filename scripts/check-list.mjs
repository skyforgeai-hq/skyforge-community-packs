// Checks the published list: signed with our key, every file is the one it describes, nothing extra, and no
// published version changed or gone. Needs only Node.
//   node check-list.mjs <folder to check> [<folder with main, to compare with>]
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

// The first is the community key. The second signed the list until 27 December 2026 and goes with the next pull request
const KEYS = process.env.PACKS_KEY ? [process.env.PACKS_KEY] : ["ed25519:Hc01aYIWI0eKX1hQG8lXZNW34CnF1kUqNMrgwgejpx0=", "ed25519:kmcA1oIezScmo2EYHbgHxwqh33MF8dGia0X9tmukdjI="]
const [now, before] = process.argv.slice(2)
const problems = []
const at = (root, ...rest) => path.join(root, "public/community", ...rest)
const raw = fs.readFileSync(at(now, "index.json"))
const signature = Buffer.from(fs.readFileSync(at(now, "index.sig"), "utf-8").trim(), "base64")
const signedWith = (key) => {
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(key.slice(8), "base64")])
  return crypto.verify(null, raw, crypto.createPublicKey({ key: spki, format: "der", type: "spki" }), signature)
}
if (!KEYS.some(signedWith)) problems.push("The list isn't signed with SkyForge's key. Only a maintainer can publish, with ./publish.sh")

const files = (list) => new Map(list.packs.flatMap((p) => p.versions.flatMap((v) => v.files.map((f) => [`${p.id}/${v.version}/${f.path}`, f.sha256]))))
const listed = files(JSON.parse(raw))
for (const [name, sha256] of listed) {
  const file = at(now, "packs", name)
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) problems.push(`${name} is in the list but not in public/community/packs`)
  else if (crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== sha256) problems.push(`${name} isn't the file the list describes`)
}
if (fs.existsSync(at(now, "packs")))
  for (const entry of fs.readdirSync(at(now, "packs"), { recursive: true, withFileTypes: true })) {
    const name = path.relative(at(now, "packs"), path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")
    if (!entry.isDirectory() && !listed.has(name)) problems.push(`${name} isn't in the list`)
  }
if (before) for (const [name, sha256] of files(JSON.parse(fs.readFileSync(at(before, "index.json"), "utf-8")))) if (listed.get(name) !== sha256) problems.push(`${name} was published already, and a published version never changes`)

console.log(problems.length ? `The published list isn't right:\n${problems.slice(0, 50).map((p) => `- ${p}`).join("\n")}` : "The list is signed, and every file matches it")
process.exit(problems.length ? 1 : 0)
