import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { type FontRecord, sourceName } from "./records.ts"

/**
 * Files that maintainers found to be what their name says, for example
 * `a320u@sha256:<of the original>`. Having a name does not mean that: names go
 * to whoever is first. Only people change official.json.
 */
const officialSchema = z.array(z.string())
export type OfficialFiles = z.infer<typeof officialSchema>

export function parseOfficial(
  json: string,
  records: readonly FontRecord[],
): OfficialFiles {
  const official = officialSchema.parse(JSON.parse(json))
  const known = new Set(
    records.filter((r) => r.removed === undefined).map(sourceName),
  )
  for (const name of official) {
    if (!known.has(name)) {
      throw new Error(`official.json: "${name}" is not in the registry`)
    }
  }
  return official
}

export const loadOfficial = async (
  root: string,
  records: readonly FontRecord[],
) => parseOfficial(await readFile(join(root, "official.json"), "utf8"), records)
