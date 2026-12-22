import { existsSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"

/**
 * Licenses that allow redistributing modified copies. Adding one here is a
 * decision about what the registry accepts, not a formality.
 */
export const acceptedLicenses = [
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "CC-BY-SA-3.0",
  "CC-BY-SA-4.0",
  "CC0-1.0",
  "GPL-2.0-only",
  "GPL-2.0-or-later",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "MIT",
  "Unlicense",
] as const

export const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

const definitionSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().min(1),
  author: z.string().min(1),
  homepage: z.httpUrl().optional(),
  license: z.enum(acceptedLicenses),
  copyright: z.string().min(1),
  source: z.strictObject({
    url: z.url({ protocol: /^https$/ }),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
})

export type FontDefinition = z.infer<typeof definitionSchema> & {
  /** Directory name under fonts/, and the package name without its scope */
  id: string
  /** Full text of the license, shipped with the package */
  licenseText: string
}

/** Names that packages of the registry itself use */
const reservedIds = ["index"]

export function parseDefinition(
  id: string,
  yaml: string,
  licenseText: string,
): FontDefinition {
  if (!slugPattern.test(id) || reservedIds.includes(id)) {
    throw new Error(`"${id}" cannot be used as a SoundFont id`)
  }
  const result = definitionSchema.safeParse(parse(yaml))
  if (!result.success) {
    throw new Error(`fonts/${id}/font.yaml:\n${z.prettifyError(result.error)}`)
  }
  return { ...result.data, id, licenseText }
}

export async function loadDefinition(
  fontsDir: string,
  id: string,
): Promise<FontDefinition> {
  const dir = join(fontsDir, id)
  const licensePath = join(dir, "LICENSE")
  if (!existsSync(licensePath)) {
    throw new Error(`fonts/${id}/LICENSE is missing`)
  }
  return parseDefinition(
    id,
    await readFile(join(dir, "font.yaml"), "utf8"),
    await readFile(licensePath, "utf8"),
  )
}

export async function listFontIds(fontsDir: string): Promise<string[]> {
  const entries = await readdir(fontsDir, { withFileTypes: true })
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
}
