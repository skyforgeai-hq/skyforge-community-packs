// Checks a pull request with a pack in submissions/. Reads the file; never unpacks or runs anything from it.
// Runs from the main branch's copy, so a pull request can't change its own checks.
//   node check.mjs <folder with main> <folder with the pull request> <author> <changed files, one per line, on stdin>
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const [main, pr, author] = process.argv.slice(2)
const changed = fs.readFileSync(0, "utf-8").split("\n").filter(Boolean)
const RESERVED = ["skyforge", "servicenow", "community", "official", "admin", "anthropic", "openai", "microsoft", "google"]
// CATEGORIES in SkyForge: packages/opencode/src/pack/schema.ts
const CATEGORIES = ["cmdb", "itsm", "itom", "csm", "hrsd", "catalog", "reporting", "ai", "development", "security", "other"]
const problems = []
const notes = []
const report = []
const say = (s) => report.push(s)
// Pack text in the report: as text, whatever it holds
const quoted = (s) => {
  const fence = "`".repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)))
  return `${fence}text\n${s}\n${fence}`
}
const word = (s) => "`" + String(s).replace(/[`\r\n|<>]/g, " ").slice(0, 200) + "`"

const other = changed.filter((f) => !/^submissions\/[^/]+$/.test(f))
if (other.length) problems.push(`Only add one file to submissions/. This also changes ${other.slice(0, 10).map(word).join(", ")}`)
const files = changed.filter((f) => /^submissions\/[^/]+$/.test(f) && f !== "submissions/.gitkeep")
if (files.length !== 1) problems.push(`Send one pack in each pull request. This has ${files.length}`)

const publishers = JSON.parse(fs.readFileSync(path.join(main, "publishers.json"), "utf-8"))
for (const file of files.slice(0, 1)) {
  const at = path.join(pr, file)
  if (!/^submissions\/[a-z0-9.-]+\.skyforge$/.test(file)) { problems.push(`${word(file)}: the file must be the .skyforge file SkyForge saved, with its own name`); continue }
  const stat = fs.lstatSync(at, { throwIfNoEntry: false })
  if (!stat?.isFile()) { problems.push(`${word(file)} isn't a file`); continue }
  if (stat.size > 2 * 1024 * 1024) { problems.push(`${word(file)} is over 2 MB`); continue }

  // publish.sh runs this too, maybe with a checkout of SkyForge
  const repo = process.env.SKYFORGE_REPO
  const [bin, ...first] = repo ? ["bun", "run", "--cwd", path.join(repo, "packages/opencode"), "--conditions=browser", "src/index.ts"] : ["skyforge"]
  const cli = (...args) => execFileSync(bin, [...first, "pack", ...args], { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 })
  try {
    cli("validate", path.resolve(at))
  } catch (err) {
    const said = `${err.stdout ?? ""}${err.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "").trim()
    problems.push(`SkyForge can't use this pack:\n\n${quoted(said.slice(0, 4000) || String(err.message))}`)
    continue
  }
  // Valid: safe names, no links, small. Read each file out of the zip without writing it
  const names = execFileSync("unzip", ["-Z1", at], { encoding: "utf-8" }).split("\n").filter((n) => n && !n.endsWith("/"))
  const read = (name) => execFileSync("unzip", ["-p", at, name.replace(/[[\]*?\\]/g, "\\$&")], { encoding: "utf-8", maxBuffer: 4 * 1024 * 1024 })
  const manifest = JSON.parse(read("pack.json"))
  const [publisher] = manifest.id.split(".")

  if (RESERVED.includes(publisher)) problems.push(`The publisher name ${word(publisher)} is reserved. Use your own or your company's`)
  if (/sky\s*forge|service\s*now/i.test(manifest.author)) problems.push("The author must be you or your company, not SkyForge or ServiceNow")
  const owners = Object.hasOwn(publishers, publisher) ? publishers[publisher] : undefined
  if (owners && !owners.map((o) => o.toLowerCase()).includes(author.toLowerCase())) problems.push(`The publisher name ${word(publisher)} belongs to ${owners.map((o) => word("@" + o)).join(", ")}. Choose another, or ask them to send it`)
  if (!owners) notes.push(`New publisher ${word(publisher)}, sent by ${word("@" + author)}. Is the name theirs to use? Then, before publishing: ${word(`./publish.sh --publisher ${publisher} ${author}`)}`)
  if (path.basename(file) !== `${manifest.id}-${manifest.version}.skyforge`) problems.push(`The file must be named ${word(`${manifest.id}-${manifest.version}.skyforge`)}`)
  if (fs.existsSync(path.join(main, "public/community/packs", manifest.id, manifest.version))) problems.push(`${word(`${manifest.id} ${manifest.version}`)} is already published. Give it a new version`)
  if (!manifest.license) problems.push("It needs a licence, such as Apache-2.0 or MIT")
  if (!CATEGORIES.includes(manifest.category)) problems.push(`It needs a category: ${CATEGORIES.join(", ")}. In SkyForge it's on the Details step`)
  if (!manifest.support) problems.push("It needs an address for reporting problems")
  if (!manifest.try?.length) problems.push("It needs at least one example request")

  const text = Object.fromEntries(names.map((n) => [n, read(n)]))
  const find = (re) => [...new Set(Object.entries(text).flatMap(([n, t]) => [...t.matchAll(re)].map((m) => `${n}: ${m[0]}`)))].slice(0, 20)
  const look = [
    ["Can change ServiceNow", Object.keys(text).filter((n) => n.startsWith("agents/") && !/^access:\s*servicenow-readonly\s*$/m.test(text[n]))],
    ["Web addresses", find(/https?:\/\/[^\s)"'`>]+/g).filter((s) => !s.startsWith("pack.json: "))],
    ["Email addresses", find(/[\w.+-]+@[\w-]+\.[\w.]+/g).filter((s) => !s.startsWith("pack.json: "))],
    ["ServiceNow instances", find(/\b[a-z0-9-]+\.service-now\.com\b/gi)],
    ["Fixed sys_ids", find(/\b[0-9a-f]{32}\b/g)],
    ["Looks like a secret", find(/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/g).map((s) => s.slice(0, 60))],
    ["Tries to steer the agent past its rules", find(/\b(?:ignore|disregard|bypass|override|turn off|disable)\b[^.\n]{0,60}\b(?:instruction|rule|governance|approval|confirm|permission|safety)[^.\n]{0,40}/gi)],
    ["Hidden characters", Object.entries(text).filter(([, t]) => /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u{e0000}-\u{e007f}]/u.test(t)).map(([n]) => n)],
  ]
  if (look[5][1].length) problems.push("It has something that looks like a password or key. Remove it, and change that key: it's public now")

  say(`## ${word(manifest.title)} ${word(manifest.version)}`)
  say(`${word(manifest.id)}, by ${word(manifest.author)}, licence ${word(manifest.license ?? "none")}. ${word(manifest.description)}`)
  say(`### Look at these\n\n| | |\n|---|---|\n${look.map(([what, hits]) => `| ${what} | ${hits.length ? hits.map(word).join("<br>") : "none"} |`).join("\n")}`)
  say(`### Everything in it\n\n${names.map((n) => `<details><summary>${n.replace(/[<>&]/g, "")}</summary>\n\n${quoted(text[n].slice(0, 60_000))}\n\n</details>`).join("\n\n")}`)
}

const head = problems.length ? `# Not ready yet\n\n${problems.map((p) => `- ${p}`).join("\n")}` : "# Checks passed\n\nA person still reads it before it's published."
const out = [head, notes.length ? `**For the maintainer**\n\n${notes.map((n) => `- ${n}`).join("\n")}` : "", ...report].filter(Boolean).join("\n\n")
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.slice(0, 900_000) + "\n")
console.log(problems.length ? head : "Checks passed")
process.exit(problems.length ? 1 : 0)
