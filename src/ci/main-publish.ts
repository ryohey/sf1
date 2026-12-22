// Publishes a package directory unless the version exists with the same content.
// Runs with the permission to publish, so it only imports from Node.
// Usage: main-publish.ts <directory> <name> <version>
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const [dir, name, version] = process.argv.slice(2)
if (dir === undefined || name === undefined || version === undefined) {
  throw new Error("Usage: main-publish.ts <directory> <name> <version>")
}
const json = JSON.parse(await readFile(join(dir, "package.json"), "utf8"))
if (json.name !== name || json.version !== version) {
  throw new Error(`Expected ${name}@${version}`)
}

const response = await fetch(
  `https://registry.npmjs.org/${name.replace("/", "%2f")}/${version}`,
)
if (response.status === 404) {
  execFileSync(
    "npm",
    ["publish", resolve(dir), "--ignore-scripts", "--tag", "latest"],
    { stdio: "inherit" },
  )
} else if (!response.ok) {
  throw new Error(`The npm registry answered ${response.status}`)
} else {
  const published = await response.json()
  if (published.sf1?.manifestSha256 !== json.sf1?.manifestSha256) {
    throw new Error(`${name}@${version} exists with other content`)
  }
  console.log(`${name}@${version} is published already`)
}
