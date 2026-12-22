import {
  AudioFiles,
  type BasicSample,
  BasicSoundBank,
  SoundBankLoader,
} from "spessasynth_core"
import { createOggEncoder } from "wasm-media-encoders"
import { describeInstrument, type InstrumentMetadata } from "./metadata.ts"
import { assignSlugs } from "./slug.ts"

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
  /** A SoundFont with this preset only, at bank 0 program 0 */
  data: Uint8Array
  metadata: InstrumentMetadata
}

/**
 * Splits a SoundFont into one SF3 file per preset.
 * The same input always gives the same bytes.
 */
export async function splitSoundFont(
  source: Uint8Array,
): Promise<SplitInstrument[]> {
  await BasicSoundBank.ready
  const bank = SoundBankLoader.fromArrayBuffer(
    source.slice().buffer as ArrayBuffer,
  )
  await compressSamples(bank.samples)

  const ids = assignSlugs(
    bank.presets.map((p) => ({
      name: p.name,
      bank: p.bankMSB,
      program: p.program,
      isDrum: p.isDrum,
    })),
  )

  return bank.presets.map((preset, i) => {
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
    const data = new Uint8Array(single.writeSF3())
    return {
      id: ids[i] as string,
      name: preset.name,
      bank: preset.bankMSB,
      program: preset.program,
      isDrum: preset.isDrum,
      data,
      metadata: describeInstrument(single, copy, data),
    }
  })
}

/**
 * Compresses the samples that get smaller by it. Ogg headers take about 4 KB,
 * so short samples stay PCM. SF3 marks the compression per sample.
 */
async function compressSamples(samples: readonly BasicSample[]) {
  const encoder = await createOggEncoder()
  for (const sample of samples) {
    if (AudioFiles.isCompressed(sample.getRawData())) {
      continue
    }
    const length = sample.sampleLength
    if (length === 0) {
      continue
    }
    const pcm = sample.getAudioData()
    const raw = sample.getRawData()
    const padded = new Float32Array(length + paddingFrames)
    padded.set(pcm)
    const isCompressed = vorbisQualities.some((quality) => {
      const ogg = encodeOgg(encoder, padded, sample.sampleRate, quality)
      if (ogg === null || ogg.length >= length * 2) {
        return false
      }
      sample.setRawData(ogg, length)
      return Math.abs(levelChange(pcm, sample.getAudioData())) <= maxLevelChange
    })
    if (!isCompressed && raw instanceof Int16Array) {
      sample.setRawData(raw)
    } else if (!isCompressed) {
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
