import {
  AudioFiles,
  type BasicPreset,
  BasicSoundBank,
  SoundBankLoader,
} from "spessasynth_core"
import { limits, toPrintable } from "./font.ts"
import { describeInstrument, type InstrumentMetadata } from "./metadata.ts"
import { readOggLength } from "./ogg.ts"
import { validateSoundFont } from "./validate.ts"

export type SoundFontFormat = "sf2" | "sf3"

/** What the original SoundFont says about itself */
export interface Credits {
  engineer?: string | undefined
  copyright?: string | undefined
}

/**
 * Writes one preset as a file of its own, at bank 0 program 0. Returns null if
 * the samples are not in the form that the format needs: a file is either SF2
 * or has only compressed samples, because FluidSynth 2.3 at times fails to
 * load SF3 files with PCM samples.
 */
export function writeInstrumentFile(
  preset: BasicPreset,
  format: SoundFontFormat,
  credits: Credits,
): Uint8Array | null {
  const name = toPrintable(preset.name) || "Instrument"
  const bank = new BasicSoundBank("sf2")
  bank.soundBankInfo = {
    name,
    version: { major: 2, minor: 4 },
    // Fixed, so that the same SoundFont always gives the same bytes
    creationDate: new Date(0),
    soundEngine: "EMU8000",
    ...(credits.engineer ? { engineer: toAscii(credits.engineer) } : {}),
    ...(credits.copyright ? { copyright: toAscii(credits.copyright) } : {}),
    software: "sf1",
  }
  const copy = bank.clonePreset(preset)
  copy.name = name
  copy.program = 0
  copy.bankMSB = 0
  copy.bankLSB = 0

  const isSf3 = format === "sf3"
  if (
    bank.samples.length === 0 ||
    bank.samples.some((s) => AudioFiles.isCompressed(s.getRawData()) !== isSf3)
  ) {
    return null
  }
  return new Uint8Array(isSf3 ? bank.writeSF3() : bank.writeSF2())
}

// The INFO strings are ASCII (SF2.04 section 5)
const toAscii = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7e]/g, "?")
    .slice(0, 200)

export interface InstrumentFile {
  name: string
  isDrum: boolean
  metadata: InstrumentMetadata
}

/**
 * Checks a written file and describes what is in it. `lengths` has the frames
 * of compressed samples without padding, by the hash of their data.
 */
export function readInstrumentFile(
  data: Uint8Array,
  format: SoundFontFormat,
  lengths: ReadonlyMap<string, number>,
): InstrumentFile {
  const errors = validateSoundFont(data, format)
  if (errors.length > 0) {
    throw new Error(errors.slice(0, 5).join(", "))
  }
  const bank = SoundBankLoader.fromArrayBuffer(
    data.slice().buffer as ArrayBuffer,
  )
  const preset = bank.presets[0] as BasicPreset

  for (const sample of bank.samples) {
    if (sample.sampleLength > limits.sampleFrames) {
      throw new Error(`the sample "${sample.name}" is too long`)
    }
    const raw = sample.getRawData()
    if (format === "sf3" && raw instanceof Uint8Array) {
      if (readOggLength(raw) > limits.sampleFrames) {
        throw new Error(`the sample "${sample.name}" is too long`)
      }
      // Throws if a decoder cannot read it
      sample.getAudioData()
      sample.releaseDecoded()
    }
  }
  return {
    name: preset.name,
    isDrum: preset.isDrum,
    metadata: describeInstrument(bank, preset, data, lengths),
  }
}
