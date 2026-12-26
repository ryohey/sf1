import { z } from "zod"

/**
 * Licenses that allow redistributing modified copies. Adding one here is a
 * decision about what the registry accepts. The text goes into licenses/.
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
  // Only for GeneralUser GS and what is made from it
  "LicenseRef-GeneralUser-GS-2.0",
  // Only for the free SoundFonts of NTONYX and what is made from them
  "LicenseRef-NTONYX-Free",
] as const

export const limits = {
  instruments: 1000,
  /** Zones of one instrument, preset and instrument levels combined */
  zones: 4096,
  /** Length of one sample in frames: ten minutes at 48 kHz */
  sampleFrames: 48000 * 600,
  /** The largest SoundFonts have about 0.4 MB */
  recordBytes: 4 * 1024 * 1024,
  /** Characters */
  description: 300,
  /** GitHub warns above 50 MB and refuses files above 100 MB */
  sourcePartBytes: 45 * 1024 * 1024,
  sourceBytes: 250 * 1024 * 1024,
  /** jsDelivr refuses npm packages above 150 MB */
  packageBytes: 150_000_000,
  /** Accepted per user in 24 hours, except from maintainers and contributors */
  submissionsPerDay: 10,
}

/** Printable text on one line: no control, invisible or direction characters */
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u, "has characters that are not printable")
    .refine((s) => s.trim() === s, "starts or ends with a space")

const slug = (max: number) =>
  z
    .string()
    .max(max)
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      "can only have lower-case letters, digits and single hyphens between them",
    )

export const fontIdSchema = slug(50)
/** A GitHub login in lower case */
export const ownerSchema = z
  .string()
  .max(39)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/)

/** What the submitter says about a SoundFont */
export const fontInfoSchema = z.strictObject({
  id: fontIdSchema,
  /** What the author calls this edition, in any form: `v3.4 Final`, `2.01` */
  edition: text(50).optional(),
  name: text(100),
  description: text(limits.description),
  author: text(100),
  license: z.enum(acceptedLicenses),
  copyright: text(200),
})
export type FontInfo = z.infer<typeof fontInfoSchema>

export interface SubmittedFont extends FontInfo {
  formatVersion: 1
  sourceSha256: string
}

/** Makes text from a SoundFont safe to show, whatever is in it. */
export const toPrintable = (name: string) =>
  name.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").trim()
