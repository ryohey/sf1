import {
  type BasicPreset,
  type BasicSample,
  type BasicSoundBank,
  type BasicZone,
  GeneratorLimits,
  type GeneratorType,
  GeneratorTypes,
} from "spessasynth_core"
import { limits } from "./font.ts"
import { hashRawData } from "./hash.ts"
import { locateSamples, type SampleLocation } from "./sample-locations.ts"

type Range = [low: number, high: number]

/**
 * What an instrument consists of, so that JavaScript can use the SoundFont
 * next to it without a SoundFont parser.
 */
export interface InstrumentMetadata {
  zones: ZoneMetadata[]
  samples: SampleMetadata[]
}

export interface ZoneMetadata {
  keyRange: Range
  velocityRange: Range
  /** Index in `samples` */
  sample: number
  /** The key that plays the sample at its own pitch */
  rootKey: number
  loop: "none" | "continuous" | "until-release"
  /**
   * SoundFont 2.04 generators by name, in the units of the specification.
   * Preset and instrument are added up; defaults are left out.
   */
  generators: Record<string, number>
}

export interface SampleMetadata extends SampleLocation {
  sampleRate: number
  /** Length and loop in sample points */
  frames: number
  loopStart: number
  loopEnd: number
  /** Cents */
  pitchCorrection: number
}

/** Generators that zones express in another way, or that only link records */
const structuralGenerators = new Set<GeneratorType>([
  GeneratorTypes.instrument,
  GeneratorTypes.keyRange,
  GeneratorTypes.velRange,
  GeneratorTypes.sampleID,
  GeneratorTypes.sampleModes,
  GeneratorTypes.overridingRootKey,
  GeneratorTypes.endOper,
])

/** Generators that have no meaning in a preset zone (SF2.04 section 8.1.3) */
const instrumentOnlyGenerators = new Set<GeneratorType>([
  GeneratorTypes.startAddrsOffset,
  GeneratorTypes.endAddrOffset,
  GeneratorTypes.startloopAddrsOffset,
  GeneratorTypes.endloopAddrsOffset,
  GeneratorTypes.startAddrsCoarseOffset,
  GeneratorTypes.endAddrsCoarseOffset,
  GeneratorTypes.startloopAddrsCoarseOffset,
  GeneratorTypes.endloopAddrsCoarseOffset,
  GeneratorTypes.keyNum,
  GeneratorTypes.velocity,
  GeneratorTypes.exclusiveClass,
])

const namedGenerators = Object.entries(GeneratorTypes).filter(
  ([, type]) =>
    type >= 0 &&
    type <= GeneratorTypes.overridingRootKey &&
    !structuralGenerators.has(type),
)

/** Describes the only preset of `bank`, which was read from `data`. */
export function describeInstrument(
  bank: BasicSoundBank,
  preset: BasicPreset,
  data: Uint8Array,
  lengths: ReadonlyMap<string, number>,
): InstrumentMetadata {
  const locations = locateSamples(data)
  if (locations.length !== bank.samples.length) {
    throw new Error(`${preset.name}: the file has other samples`)
  }
  return {
    zones: describeZones(preset).map(({ sample, ...zone }) => ({
      ...zone,
      sample: bank.samples.indexOf(sample),
    })),
    samples: bank.samples.map((sample, i) => ({
      ...(locations[i] as SampleLocation),
      sampleRate: sample.sampleRate,
      frames: lengths.get(hashRawData(sample)) ?? sample.sampleLength,
      loopStart: sample.loopStart,
      loopEnd: sample.loopEnd,
      pitchCorrection: sample.pitchCorrection,
    })),
  }
}

/** Combines the preset and instrument zones that can sound together. */
export function describeZones(preset: BasicPreset) {
  const zoneCount = preset.zones.reduce(
    (sum, zone) => sum + zone.instrument.zones.length,
    0,
  )
  if (zoneCount > limits.zones) {
    throw new Error(`${zoneCount} zones are more than ${limits.zones}`)
  }
  const zones: (Omit<ZoneMetadata, "sample"> & { sample: BasicSample })[] = []
  for (const presetZone of preset.zones) {
    const { instrument } = presetZone
    for (const zone of instrument.zones) {
      const keyRange = intersect(
        rangeOf("keyRange", presetZone, preset.globalZone),
        rangeOf("keyRange", zone, instrument.globalZone),
      )
      const velocityRange = intersect(
        rangeOf("velRange", presetZone, preset.globalZone),
        rangeOf("velRange", zone, instrument.globalZone),
      )
      if (keyRange === null || velocityRange === null) {
        continue
      }
      const instrumentValue = (type: GeneratorType, fallback: number) =>
        zone.getGenerator(
          type,
          instrument.globalZone.getGenerator(type, fallback),
        )
      const generators: Record<string, number> = {}
      for (const [name, type] of namedGenerators) {
        const { def, min, max } = GeneratorLimits[type]
        const offset = instrumentOnlyGenerators.has(type)
          ? 0
          : presetZone.getGenerator(
              type,
              preset.globalZone.getGenerator(type, 0),
            )
        const sum = instrumentValue(type, def) + offset
        const value = Math.min(max, Math.max(min, sum))
        if (value !== def) {
          generators[name] = value
        }
      }
      const rootKey = instrumentValue(GeneratorTypes.overridingRootKey, -1)
      zones.push({
        keyRange,
        velocityRange,
        sample: zone.sample,
        rootKey: rootKey >= 0 ? rootKey : zone.sample.originalKey,
        loop: loopOf(instrumentValue(GeneratorTypes.sampleModes, 0)),
        generators,
      })
    }
  }
  return zones
}

export function rangeOf(
  kind: "keyRange" | "velRange",
  zone: BasicZone,
  globalZone: BasicZone,
): Range {
  const has = kind === "keyRange" ? "hasKeyRange" : "hasVelRange"
  const source = zone[has] ? zone : globalZone
  return source[has] ? [source[kind].min, source[kind].max] : [0, 127]
}

function intersect(a: Range, b: Range): Range | null {
  const low = Math.max(a[0], b[0])
  const high = Math.min(a[1], b[1])
  return low <= high ? [low, high] : null
}

function loopOf(sampleModes: number): ZoneMetadata["loop"] {
  switch (sampleModes) {
    case 1:
      return "continuous"
    case 3:
      return "until-release"
    default:
      return "none"
  }
}
