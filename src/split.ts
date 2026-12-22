import {
  AudioFiles,
  type BasicPreset,
  type BasicSample,
  BasicSoundBank,
  SoundBankLoader,
} from "spessasynth_core"
import { createOggEncoder } from "wasm-media-encoders"
import { describeInstrument, type InstrumentMetadata } from "./metadata.ts"
import { assignSlugs } from "./slug.ts"
import { validateSoundFont } from "./validate.ts"

/**
 * Part of what identifies a build. Raise it when the output for the same
 * SoundFont changes: the splitting, the encoder or its quality.
 */
export const splitterVersion = 1

/** Tried in this order, until the sample keeps its level */
const vorbisQualities = [4, 7, 10]

/**
 * Vorbis cuts high frequencies, which mutes samples that consist of little
 * else, such as bird songs.
 */
const maxLevelChange = 0.3 // dB

/**
 * Silence added to the end of compressed samples. Browsers cut the last frames
 * of a stream, which would move the loop of samples that end with it.
 */
const paddingFrames = 256

export interface SplitInstrument {
  id: string
  name: string
  /** Where the preset was in the original SoundFont */
  bank: number
  program: number
  isDrum: boolean
  format: "sf2" | "sf3"
  /** A SoundFont with this preset only, at bank 0 program 0 */
  data: Uint8Array
  metadata: InstrumentMetadata
}

/**
 * Splits a SoundFont into one file per preset.
 * The same input always gives the same bytes.
 */
export async function splitSoundFont(
  source: Uint8Array,
): Promise<SplitInstrument[]> {
  await BasicSoundBank.ready
  const load = () =>
    SoundBankLoader.fromArrayBuffer(source.slice().buffer as ArrayBuffer)
  const original = load()
  const compressed = load()
  await compressSamples(compressed.samples)

  const ids = assignSlugs(
    original.presets.map((p) => ({
      name: p.name,
      bank: p.bankMSB,
      program: p.program,
      isDrum: p.isDrum,
    })),
  )

  return original.presets.map((preset, i) => {
    const sf2 = extractPreset(original, i, "sf2")
    const sf3 = extractPreset(compressed, i, "sf3")
    const smallest =
      sf3 !== null && (sf2 === null || sf3.data.length < sf2.data.length)
        ? sf3
        : sf2
    if (smallest === null) {
      throw new Error(`${preset.name} cannot be written`)
    }
    const errors = validateSoundFont(smallest.data, smallest.format)
    if (errors.length > 0) {
      throw new Error(
        `${preset.name} is not a valid SoundFont:\n${errors.join("\n")}`,
      )
    }
    return {
      id: ids[i] as string,
      name: preset.name,
      bank: preset.bankMSB,
      program: preset.program,
      isDrum: preset.isDrum,
      ...smallest,
    }
  })
}

/**
 * Writes one preset as a file of its own. A file is either SF2 or has only
 * compressed samples: FluidSynth 2.3 at times fails to load SF3 files with PCM
 * samples, because it reads their samples in parallel.
 */
function extractPreset(
  bank: BasicSoundBank,
  index: number,
  format: "sf2" | "sf3",
): Pick<SplitInstrument, "format" | "data" | "metadata"> | null {
  const preset = bank.presets[index] as BasicPreset
  const single = new BasicSoundBank("sf2")
  single.soundBankInfo = {
    ...bank.soundBankInfo,
    name: preset.name,
    // spessasynth reads a date it can't parse as today, which would change
    // the bytes on every build
    creationDate: new Date(0),
  }
  const copy = single.clonePreset(preset)
  copy.program = 0
  copy.bankMSB = 0
  copy.bankLSB = 0

  const wantsCompressed = format === "sf3"
  if (
    single.samples.some(
      (s) => AudioFiles.isCompressed(s.getRawData()) !== wantsCompressed,
    )
  ) {
    return null
  }
  const data = new Uint8Array(
    wantsCompressed ? single.writeSF3() : single.writeSF2(),
  )
  return { format, data, metadata: describeInstrument(single, copy, data) }
}

/** Compresses every sample that keeps its level. The others stay PCM. */
async function compressSamples(samples: readonly BasicSample[]) {
  const encoder = await createOggEncoder()
  for (const sample of samples) {
    const raw = sample.getRawData()
    const length = sample.sampleLength
    if (AudioFiles.isCompressed(raw) || length === 0) {
      continue
    }
    const pcm = sample.getAudioData()
    const padded = new Float32Array(length + paddingFrames)
    padded.set(pcm)
    const keepsLevel = vorbisQualities.some((quality) => {
      const ogg = encodeOgg(encoder, padded, sample.sampleRate, quality)
      if (ogg === null) {
        return false
      }
      sample.setRawData(ogg, length)
      return Math.abs(levelChange(pcm, sample.getAudioData())) <= maxLevelChange
    })
    if (!keepsLevel) {
      sample.setAudioData(pcm, sample.sampleRate)
    }
  }
}

function levelChange(before: Float32Array, after: Float32Array) {
  const energy = (data: Float32Array) => data.reduce((sum, v) => sum + v * v, 0)
  const original = energy(before)
  return original === 0 ? 0 : 10 * Math.log10(energy(after) / original)
}

type OggEncoder = Awaited<ReturnType<typeof createOggEncoder>>

function encodeOgg(
  encoder: OggEncoder,
  pcm: Float32Array,
  sampleRate: number,
  vbrQuality: number,
): Uint8Array | null {
  try {
    encoder.configure({
      channels: 1,
      sampleRate,
      vbrQuality,
      // Random by default, which would change the bytes on every build
      oggSerialNo: 0,
    })
  } catch {
    // Vorbis does not take every sample rate
    return null
  }
  const chunks: Uint8Array[] = []
  const chunkSize = 4096
  for (let i = 0; i < pcm.length; i += chunkSize) {
    // The encoder owns the returned memory, so it has to be copied
    chunks.push(encoder.encode([pcm.subarray(i, i + chunkSize)]).slice())
  }
  chunks.push(encoder.finalize().slice())
  return Buffer.concat(chunks)
}
