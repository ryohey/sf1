import { z } from "zod"
import { limits, type SubmittedFont, submittedFontSchema } from "./font.ts"
import { sha256 } from "./hash.ts"

const partName = (index: number) =>
  `source.sf2.${String(index).padStart(3, "0")}`

/** The files of a submission: font.json and the SoundFont in parts. */
export function createSubmission(
  font: Omit<SubmittedFont, "formatVersion" | "sourceSha256">,
  source: Uint8Array,
): Map<string, Uint8Array> {
  const checked = submittedFontSchema.safeParse({
    formatVersion: 1,
    ...font,
    sourceSha256: sha256(source),
  })
  if (!checked.success) {
    throw new Error(z.prettifyError(checked.error))
  }
  if (source.length > limits.sourceBytes) {
    throw new Error(`The file is larger than ${limits.sourceBytes} bytes`)
  }
  const files = new Map<string, Uint8Array>([
    ["font.json", Buffer.from(`${JSON.stringify(checked.data, null, 2)}\n`)],
  ])
  for (let i = 0; i * limits.sourcePartBytes < source.length; i++) {
    const start = i * limits.sourcePartBytes
    files.set(
      partName(i),
      source.subarray(start, start + limits.sourcePartBytes),
    )
  }
  return files
}

/** Reads the files of a submission, which may contain anything. */
export function readSubmission(files: ReadonlyMap<string, Uint8Array>): {
  font: SubmittedFont
  source: Uint8Array
} {
  const json = files.get("font.json")
  if (json === undefined) {
    throw new Error("font.json is missing")
  }
  if (json.length > limits.fontJsonBytes) {
    throw new Error("font.json is too large")
  }
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json))
  } catch {
    throw new Error("font.json is not JSON")
  }
  const font = submittedFontSchema.safeParse(value)
  if (!font.success) {
    throw new Error(`font.json: ${z.prettifyError(font.error)}`)
  }

  const parts: Uint8Array[] = []
  for (let i = 0; i < files.size - 1; i++) {
    const part = files.get(partName(i))
    if (part === undefined) {
      throw new Error("there are files that do not belong to a submission")
    }
    parts.push(part)
  }
  const source = Buffer.concat(parts)
  if (source.length === 0 || source.length > limits.sourceBytes) {
    throw new Error("the SoundFont is missing or too large")
  }
  if (sha256(source) !== font.data.sourceSha256) {
    throw new Error("the SoundFont does not match sourceSha256")
  }
  return { font: font.data, source }
}
