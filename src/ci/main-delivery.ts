// Checks that every mirror delivers what was accepted, byte for byte.
// Usage: main-delivery.ts <version of the index> [<version of @sf1/soundfonts>]
import { setTimeout } from "node:timers/promises"
import { indexPackageName, registryInfo } from "../package.ts"
import { loadRecords } from "../records.ts"
import { checkDelivery } from "./delivery.ts"

const [indexVersion, packageVersion] = process.argv.slice(2)
if (!indexVersion) {
  throw new Error("Usage: main-delivery.ts <index version> [<package version>]")
}
const records = (await loadRecords(".")).filter(
  (r) =>
    r.removed === undefined &&
    (!packageVersion || r.packageVersion === packageVersion),
)
const count = records.reduce((sum, r) => sum + r.instruments.length, 0)
if (count === 0) {
  throw new Error("There is nothing to download")
}
// Mirrors remember for minutes that a file was missing, so asking them before
// npm has the version would make it unavailable for everybody
await waitForNpm(indexPackageName, indexVersion)
for (const { package: name, packageVersion } of records) {
  await waitForNpm(name, packageVersion)
}
for (const mirror of registryInfo.files) {
  const problems = await checkDelivery(mirror, records, {
    indexVersion,
    fetch: (url) => fetch(url, { signal: AbortSignal.timeout(60_000) }),
    wait: () => setTimeout(30_000),
  })
  for (const problem of problems) {
    console.error(problem)
  }
  console.log(`${mirror}: ${count - problems.length} of ${count} instruments`)
  if (problems.length > 0) {
    process.exitCode = 1
  }
}

async function waitForNpm(name: string, version: string) {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}/${version}`
  for (let attempt = 1; ; attempt++) {
    const { ok, status } = await fetch(url)
    if (ok) {
      return
    }
    if (attempt === 40) {
      throw new Error(`${url}: status ${status}`)
    }
    await setTimeout(30_000)
  }
}
