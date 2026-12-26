import { limits } from "./font.ts"
import { sha256 } from "./hash.ts"

const partName = (index: number) =>
  `source.sf2.${String(index).padStart(3, "0")}`

/** Where a commit of a pull request has the original SoundFont */
export const sourceDirectory = (owner: string, id: string) =>
  ["submissions", owner, id] as const

/** Cuts a SoundFont into files that GitHub takes. */
export function createSourceParts(source: Uint8Array): Map<string, Uint8Array> {
  if (source.length > limits.sourceBytes) {
    throw new Error(`The file is larger than ${limits.sourceBytes} bytes`)
  }
  const files = new Map<string, Uint8Array>()
  for (let i = 0; i * limits.sourcePartBytes < source.length; i++) {
    const start = i * limits.sourcePartBytes
    files.set(
      partName(i),
      source.subarray(start, start + limits.sourcePartBytes),
    )
  }
  return files
}

/** Puts the parts together again. They may contain anything. */
export function joinSourceParts(
  files: ReadonlyMap<string, Uint8Array>,
  expectedSha256: string,
): Uint8Array {
  const parts: Uint8Array[] = []
  for (let i = 0; i < files.size; i++) {
    const part = files.get(partName(i))
    if (part === undefined) {
      throw new Error("there are files that are not parts of the SoundFont")
    }
    parts.push(part)
  }
  const source = Buffer.concat(parts)
  if (source.length === 0 || source.length > limits.sourceBytes) {
    throw new Error("the SoundFont is missing or too large")
  }
  if (sha256(source) !== expectedSha256) {
    throw new Error("the SoundFont does not match sourceSha256")
  }
  return source
}
