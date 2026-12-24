import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { type FontRecord, sourceName } from "./records.ts"

/**
 * Files that maintainers recommend, for example
 * `a320u@sha256:<of the original>`. Having a name does not mean that: names go
 * to whoever is first. Only people change recommended.json.
 */
const recommendedSchema = z.array(z.string())
export type RecommendedFiles = z.infer<typeof recommendedSchema>

export function parseRecommended(
  json: string,
  records: readonly FontRecord[],
): RecommendedFiles {
  const recommended = recommendedSchema.parse(JSON.parse(json))
  const known = new Set(
    records.filter((r) => r.removed === undefined).map(sourceName),
  )
  for (const name of recommended) {
    if (!known.has(name)) {
      throw new Error(`recommended.json: "${name}" is not in the registry`)
    }
  }
  return recommended
}

export const loadRecommended = async (
  root: string,
  records: readonly FontRecord[],
) =>
  parseRecommended(
    await readFile(join(root, "recommended.json"), "utf8"),
    records,
  )
