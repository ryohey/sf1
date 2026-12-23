// Writes the first version of @sf1/soundfonts, because CI cannot create packages.
// Usage: main-placeholder.ts <directory>
import { createPlaceholderPackage, writePackage } from "../package.ts"

const dir = process.argv[2]
if (dir === undefined) {
  throw new Error("Usage: main-placeholder.ts <directory>")
}
await writePackage(createPlaceholderPackage(), dir)
