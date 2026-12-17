import fs from "node:fs"
import path from "node:path"
import { neonConnectionHost } from "../src/lib/db/neon-production-guard"

const file = path.join(process.cwd(), ".env.production.local")
if (!fs.existsSync(file)) {
  console.log("status=missing_file")
  process.exit(0)
}
let url = ""
for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
  const m = line.trim().match(/^DATABASE_URL=(.*)$/)
  if (m) url = m[1]!.replace(/^["']|["']$/g, "").trim()
}
const placeholder = !url || url.includes("[SENSITIVE]")
console.log("status=ok")
console.log("placeholder", placeholder)
if (!placeholder) console.log("production_host", neonConnectionHost(url))

const local = path.join(process.cwd(), ".env.local")
let dev = ""
if (fs.existsSync(local)) {
  for (const line of fs.readFileSync(local, "utf8").split(/\r?\n/)) {
    const m = line.trim().match(/^DATABASE_URL=(.*)$/)
    if (m) dev = m[1]!.replace(/^["']|["']$/g, "").trim()
  }
}
if (dev && !dev.includes("[SENSITIVE]")) console.log("development_host", neonConnectionHost(dev))