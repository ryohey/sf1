import { limits, toPrintable } from "./font.ts"
import { findChunk, readText } from "./riff.ts"

/**
 * What a SoundFont says about itself, in one line: its name inside the file,
 * or the first line of its comment if the name says nothing new.
 */
export function describeSoundFont(
  source: Uint8Array,
  name: string | undefined,
): string | undefined {
  const [title] = readInfo(source, "INAM")
  const [comment] = readInfo(source, "ICMT")
  return title === undefined || title === name ? (comment ?? title) : title
}

/** The lines of a text in the INFO list that are not empty */
export function readInfo(source: Uint8Array, id: string): string[] {
  const view = new DataView(source.buffer, source.byteOffset, source.byteLength)
  let text: string
  try {
    const { start, size } = findChunk(view, "INFO", id)
    text = readText(view, start, size)
  } catch {
    return [] // Comments are optional, and `check` reports broken files
  }
  return text
    .split(/[\r\n]+/)
    .map((line) => toPrintable(line).slice(0, limits.description).trim())
    .filter((line) => line !== "")
}
