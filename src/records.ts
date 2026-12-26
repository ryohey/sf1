import { existsSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { fontInfoSchema, ownerSchema, sha256Schema } from "./font.ts"

const fingerprintSchema = z.string().regex(/^[0-9a-f]{32}$/)

export const relatedSchema = z.array(
  z.strictObject({
    font: z.string(),
    /** Part of this font's distinct samples that the other one has */
    sharedSamples: z.number().min(0).max(1),
  }),
)
/** Other SoundFonts with the same samples, most similar first */
export type RelatedFonts = z.infer<typeof relatedSchema>

/**
 * What the registry keeps about a SoundFont, in
 * records/<id>/<package version>.json. The submitter makes it, and a pull
 * request adds it. The SoundFonts themselves are only on npm.
 */
export const recordSchema = z.strictObject({
  formatVersion: z.literal(1),
  /** Who submitted it: GitHub login at the time, and account id, which cannot be reused */
  owner: ownerSchema,
  ownerId: z.int().positive(),
  ...fontInfoSchema.shape,
  sourceSha256: sha256Schema,
  splitterVersion: z.int().positive(),
  /** Only in records from when the registry wrote them itself */
  pullRequest: z.int().positive().optional(),
  /** Has the original in submissions/<owner>/<id>/ */
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  /** When it was submitted, by the clock of the submitter */
  acceptedAt: z.iso.datetime(),
  package: z.string(),
  packageVersion: z.string(),
  /** Set by a maintainer to take the SoundFont out of the index */
  removed: z.string().optional(),
  /** Only in records from when the registry wrote them itself */
  related: relatedSchema.optional(),
  instruments: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      format: z.enum(["sf2", "sf3"]),
      /** Of the file */
      sha256: sha256Schema,
      /** Same for all files that sound the same */
      sound: fingerprintSchema,
      /** Of its samples. Finds substitutes even when the SoundFont is gone. */
      samples: z.array(fingerprintSchema),
    }),
  ),
})
export type FontRecord = z.infer<typeof recordSchema>

export const recordPath = (record: Pick<FontRecord, "id" | "packageVersion">) =>
  `records/${record.id}/${record.packageVersion}.json`

export const samplesOf = (record: Pick<FontRecord, "instruments">) =>
  new Set(record.instruments.flatMap((i) => i.samples))

/**
 * Names one file. SoundFonts have no reliable version numbers: files with the
 * same number differ, and a new number can be something else altogether.
 */
export const sourceName = (record: Pick<FontRecord, "id" | "sourceSha256">) =>
  `${record.id}@sha256:${record.sourceSha256}`

/** For people */
export const shortName = (record: Pick<FontRecord, "id" | "sourceSha256">) =>
  `${record.id}@${record.sourceSha256.slice(0, 12)}`

export async function loadRecords(root: string): Promise<FontRecord[]> {
  const dir = join(root, "records")
  if (!existsSync(dir)) {
    return []
  }
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const paths = entries
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => join(e.parentPath, e.name))
    .sort()
  const records = await Promise.all(
    paths.map(async (path) =>
      recordSchema.parse(JSON.parse(await readFile(path, "utf8"))),
    ),
  )
  return records.sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt))
}

/** The only form of a record that is accepted, so that nothing else hides in it */
export const formatRecord = (record: FontRecord) =>
  `${JSON.stringify(recordSchema.parse(record), null, 2)}\n`
