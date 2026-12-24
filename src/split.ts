import {
  AudioFiles,
  type BasicPreset,
  type BasicSample,
  BasicSoundBank,
  GeneratorTypes,
  SoundBankLoader,
} from "spessasynth_core"
import { createOggEncoder } from "wasm-media-encoders"
import {
  fingerprintPreset,
  hashSamples,
  type InstrumentFingerprint,
} from "./fingerprint.ts"
import { limits, toPrintable } from "./font.ts"
import { hashRawData } from "./hash.ts"
import {
  type Credits,
  type InstrumentFile,
  readInstrumentFile,
  type SoundFontFormat,
  writeInstrumentFile,
} from "./instrument-file.ts"
import { rangeOf } from "./metadata.ts"
import { assignSlugs } from "./slug.ts"

/** Tried in this order, until the sample keeps its level */
const vorbisQualities = [4, 7, 10]

/**
 * Vorbis cuts high frequencies, which mutes samples that consist of little
 * else, such as bird songs.
 */
const maxLevelChange = 0.3 // dB

/**
 * Vorbis can exceed the peak of the original. Players that decode to 16 bits,
 * such as FluidSynth (at least 2.3 to 2.6), wrap what is above full scale around, which is
 * a loud click. Samples that would do so are made slightly quieter. That is no
 * reason for a higher quality, which can double the size, unless it is a lot.
 */
const maxPeak = 0.999
const minGain = 10 ** (-1.5 / 20) // -1.5 dB
const maxPeakAttempts = 8

/**
 * Silence added to the end of compressed samples. Browsers cut the last frames
 * of a stream, which would move the loop of samples that end with it.
 */
const paddingFrames = 256

export interface SplitInstrument extends InstrumentFile {
  id: string
  /** Where the preset was in the original SoundFont */
  bank: number
  program: number
  format: SoundFontFormat
  /** A SoundFont with this preset only, at bank 0 program 0 */
  data: Uint8Array
  fingerprint: InstrumentFingerprint
}

/**
 * Songs name instruments by the hash of the file, so everybody who splits the
 * same SoundFont has to get the same bytes. A change of the splitting, the
 * encoder or its quality breaks that and raises this version.
 */
export const splitterVersion = 2

/** Splits a SoundFont into one file per preset. Depends on nothing else. */
export async function splitSoundFont(
  source: Uint8Array,
): Promise<SplitInstrument[]> {
  await BasicSoundBank.ready
  const load = () =>
    SoundBankLoader.fromArrayBuffer(source.slice().buffer as ArrayBuffer)
  if (!isSoundFont(source)) {
    throw new Error("not a SoundFont 2 file")
  }
  const original = load()
  if (original.presets.length > limits.instruments) {
    throw new Error(
      `${original.presets.length} presets are more than ${limits.instruments}`,
    )
  }
  if (original.presets.length === 0) {
    throw new Error("there are no presets")
  }
  for (const sample of original.samples) {
    if (sample.sampleLength > limits.sampleFrames) {
      throw new Error(`the sample "${toPrintable(sample.name)}" is too long`)
    }
  }
  const sampleHashes = hashSamples(original.samples)
  const compressed = load()
  const lengths = await compressSamples(compressed)
  const { engineer, copyright } = original.soundBankInfo
  const credits: Credits = { engineer, copyright }

  const ids = assignSlugs(
    original.presets.map((p) => ({
      name: p.name,
      bank: p.bankMSB,
      program: p.program,
      isDrum: p.isDrum,
    })),
  )

  return original.presets.map((preset, i) => {
    const sf2 = writeInstrumentFile(preset, "sf2", credits)
    const sf3 = writeInstrumentFile(
      compressed.presets[i] as BasicPreset,
      "sf3",
      credits,
    )
    const format =
      sf3 !== null && (sf2 === null || sf3.length < sf2.length) ? "sf3" : "sf2"
    const data = format === "sf3" ? sf3 : sf2
    if (data === null) {
      throw new Error(
        `"${toPrintable(preset.name)}" has no samples that can be used`,
      )
    }
    try {
      return {
        id: ids[i] as string,
        bank: preset.bankMSB,
        program: preset.program,
        format,
        data,
        fingerprint: fingerprintPreset(preset, sampleHashes),
        ...readInstrumentFile(data, format, lengths),
      }
    } catch (e) {
      throw new Error(`"${toPrintable(preset.name)}": ${(e as Error).message}`)
    }
  })
}

/** The loader also reads other formats, which the registry does not take. */
const isSoundFont = (data: Uint8Array) =>
  Buffer.from(data.subarray(0, 4)).equals(Buffer.from("RIFF")) &&
  Buffer.from(data.subarray(8, 12)).equals(Buffer.from("sfbk"))

/**
 * Compresses every sample that keeps its level. The others stay PCM. Returns
 * the lengths without padding, by the hash of the compressed data.
 */
async function compressSamples(bank: BasicSoundBank) {
  const encoder = await createOggEncoder()
  const lengths = new Map<string, number>()
  for (const group of groupByStereo(bank)) {
    const waveforms = group
      .filter(
        (s) => s.sampleLength > 0 && !AudioFiles.isCompressed(s.getRawData()),
      )
      .map((s) => ({ sample: s, pcm: s.getAudioData() }))

    // It only decreases, so this ends
    let gain = 1
    let gains: (number | null)[]
    do {
      gains = waveforms.map((w) => compress(encoder, w.sample, w.pcm, gain))
      gain = Math.min(gain, ...gains.filter((g) => g !== null))
    } while (gains.some((g) => g !== null && g !== gain))

    waveforms.forEach((w, i) => {
      if (gains[i] !== null) {
        lengths.set(hashRawData(w.sample), w.pcm.length)
      }
    })
  }
  return lengths
}

/**
 * Samples that have to get the same gain to keep the balance: those that sound
 * together at opposite sides. The links between left and right samples cannot
 * be used, because in many SoundFonts, such as Fluid R3, they are missing or
 * wrong.
 */
export function groupByStereo(bank: BasicSoundBank): BasicSample[][] {
  const groups = new Map(bank.samples.map((s) => [s, [s]]))
  for (const { zones, globalZone } of bank.instruments) {
    const sides = Map.groupBy(zones, (zone) => {
      const pan = zone.getGenerator(
        GeneratorTypes.pan,
        globalZone.getGenerator(GeneratorTypes.pan, 0),
      )
      const keys = rangeOf("keyRange", zone, globalZone)
      const velocities = rangeOf("velRange", zone, globalZone)
      return [Math.sign(pan), Math.abs(pan), ...keys, ...velocities].join()
    })
    for (const [key, right] of sides) {
      // The zones at the other side with the same pan and ranges, in order
      const left = key.startsWith("1,") ? sides.get(`-${key}`) : undefined
      left?.slice(0, right.length).forEach((zone, i) => {
        const a = groups.get(zone.sample)
        const b = groups.get((right[i] as typeof zone).sample)
        if (a === undefined || b === undefined || a === b) {
          return
        }
        a.push(...b)
        for (const sample of b) {
          groups.set(sample, a)
        }
      })
    }
  }
  return [...new Set(groups.values())]
}

/**
 * Returns the gain that was needed, at most `maxGain`, or null if the sample
 * stays PCM because no quality keeps its level.
 */
function compress(
  encoder: OggEncoder,
  sample: BasicSample,
  pcm: Float32Array,
  maxGain: number,
): number | null {
  const padded = new Float32Array(pcm.length + paddingFrames)
  padded.set(pcm)
  for (const quality of vorbisQualities) {
    let gain = maxGain
    for (
      let attempt = 0;
      attempt < maxPeakAttempts && gain >= minGain;
      attempt++
    ) {
      const input = gain === 1 ? padded : padded.map((v) => v * gain)
      const ogg = encodeOgg(encoder, input, sample.sampleRate, quality)
      if (ogg === null) {
        break
      }
      sample.setRawData(ogg, pcm.length)
      const decoded = sample.getAudioData()
      if (Math.abs(levelChange(input, decoded)) > maxLevelChange) {
        break
      }
      const peak = peakOf(decoded)
      if (peak <= maxPeak) {
        return gain
      }
      gain *= (maxPeak / peak) * 0.999
    }
  }
  sample.setAudioData(pcm, sample.sampleRate)
  return null
}

const peakOf = (data: Float32Array) =>
  data.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0)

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
