// Writes the package with the list of all SoundFonts.
// Usage: main-index.ts <directory> <version>

import { loadTransfers } from "../names.ts"
import {
  createFontIndex,
  createHashIndex,
  createIndexPackage,
  writePackage,
} from "../package.ts"
import { loadRecommended } from "../recommended.ts"
import { loadRecords } from "../records.ts"

const [dir, version] = process.argv.slice(2)
if (dir === undefined || version === undefined) {
  throw new Error("Usage: main-index.ts <directory> <version>")
}
const records = await loadRecords(".")
const index = createFontIndex(
  records,
  await loadRecommended(".", records),
  await loadTransfers("."),
)
await writePackage(
  createIndexPackage(index, createHashIndex(records), version),
  dir,
)
