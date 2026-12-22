import type { FontDefinition } from "./definition.ts"
import { sha256 } from "./hash.ts"
import { type SplitInstrument, splitterVersion } from "./split.ts"

export const packageScope = "@sf1"

export interface InstrumentEntry {
  id: string
  name: string
  /**
   * `sf2` is a SoundFont 2 file, `sf3` the same with Ogg Vorbis samples.
   * Whichever is smaller.
   */
  format: "sf2" | "sf3"
  /** Path of the SoundFont in the package */
  file: string
  /** Path of the JSON file that describes the SoundFont */
  metadata: string
  size: number
  sha256: string
  isDrum: boolean
  /** Bank and program in the original SoundFont. The file itself uses 0 and 0. */
  bank: number
  program: number
}

export interface FontManifest {
  formatVersion: 1
  id: string
  version: string
  name: string
  description: string
  author: string
  homepage?: string
  license: string
  copyright: string
  source: { url: string; sha256: string }
  splitterVersion: number
  instruments: InstrumentEntry[]
}

export function createManifest(
  definition: FontDefinition,
  instruments: readonly SplitInstrument[],
): FontManifest {
  const { licenseText: _, id, version, ...rest } = definition
  return {
    formatVersion: 1,
    id,
    version,
    ...rest,
    splitterVersion,
    instruments: instruments.map(({ data, metadata: _, ...instrument }) => ({
      id: instrument.id,
      name: instrument.name,
      format: instrument.format,
      file: `instruments/${instrument.id}.${instrument.format}`,
      metadata: `instruments/${instrument.id}.json`,
      size: data.length,
      sha256: sha256(data),
      isDrum: instrument.isDrum,
      bank: instrument.bank,
      program: instrument.program,
    })),
  }
}
