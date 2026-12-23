import type {
  BasicPreset,
  BasicSample,
  BasicZone,
  Modulator,
} from "spessasynth_core"
import { hashRawData, sha256 } from "./hash.ts"
import { describeZones } from "./metadata.ts"

/**
 * Identifies how an instrument sounds. Names, credits and the layout of the
 * file have no influence, so copies of a SoundFont that differ in these have
 * the same fingerprints.
 */
export interface InstrumentFingerprint {
  /** Samples, zones, generators and modulators */
  sound: string
  /** Its samples, without the ones too short to say where they come from */
  samples: string[]
}

/** Single-cycle waves and clicks look alike in unrelated SoundFonts */
const minDistinctFrames = 2000

const shorten = (hash: string) => hash.slice(0, 32)

export const hashSamples = (samples: readonly BasicSample[]) =>
  new Map(samples.map((s) => [s, shorten(hashRawData(s))]))

export function fingerprintPreset(
  preset: BasicPreset,
  sampleHashes: ReadonlyMap<BasicSample, string>,
): InstrumentFingerprint {
  const zones = describeZones(preset).map(({ sample, ...zone }) =>
    JSON.stringify([
      zone,
      sampleHashes.get(sample),
      sample.sampleRate,
      sample.pitchCorrection,
      zone.loop === "none" ? null : [sample.loopStart, sample.loopEnd],
    ]),
  )
  const modulators = [
    preset.globalZone,
    ...preset.zones,
    ...preset.zones.flatMap((zone) => [
      zone.instrument.globalZone,
      ...zone.instrument.zones,
    ]),
  ].map(describeModulators)

  const samples = preset.zones
    .flatMap((zone) => zone.instrument.zones.map((z) => z.sample))
    .filter((sample) => sample.sampleLength >= minDistinctFrames)
    .map((sample) => sampleHashes.get(sample) ?? "")
  return {
    sound: shorten(
      sha256(Buffer.from(JSON.stringify([zones.sort(), modulators.sort()]))),
    ),
    samples: [...new Set(samples)].sort(),
  }
}

const describeModulators = (zone: BasicZone) =>
  zone.modulators.map(describeModulator).sort().join()

const describeModulator = (modulator: Modulator) =>
  JSON.stringify([
    String(modulator.primarySource),
    String(modulator.secondarySource),
    modulator.destination,
    modulator.transformAmount,
    modulator.transformType,
  ])
