// Checks that every mirror delivers what was accepted, byte for byte.
// Usage: main-delivery.ts <version of the index> [<version of @sf1/soundfonts>]
import { setTimeout } from "node:timers/promises"
import { registryInfo } from "../package.ts"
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
