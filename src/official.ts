import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { fontIdSchema } from "./font.ts"
import { type FontRecord, sourceName } from "./records.ts"

/**
 * Short names of the SoundFonts that maintainers chose, for example
 * `a320u` for `ryohey/a320u@sha256:<of the original>`. Only people change official.json.
 */
const officialSchema = z.record(fontIdSchema, z.string())
export type OfficialFonts = z.infer<typeof officialSchema>

export function parseOfficial(
  json: string,
  records: readonly FontRecord[],
): OfficialFonts {
  const official = officialSchema.parse(JSON.parse(json))
  const known = new Set(
    records.filter((r) => r.removed === undefined).map(sourceName),
  )
  for (const [name, reference] of Object.entries(official)) {
    if (!known.has(reference)) {
      throw new Error(
        `official.json: "${name}" is "${reference}", which is not in the registry`,
      )
    }
  }
  return official
}

export const loadOfficial = async (
  root: string,
  records: readonly FontRecord[],
) => parseOfficial(await readFile(join(root, "official.json"), "utf8"), records)
