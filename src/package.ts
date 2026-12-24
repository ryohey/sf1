import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { limits, type SubmittedFont } from "./font.ts"
import { sha256 } from "./hash.ts"
import { holderOf, type NameTransfers } from "./names.ts"
import type { RecommendedFiles } from "./recommended.ts"
import { type FontRecord, sourceName } from "./records.ts"
import { type SplitInstrument, splitterVersion } from "./split.ts"

const packageScope = "@sf1"
/** Every version of this package holds one SoundFont */
export const fontPackageName = `${packageScope}/soundfonts`
export const indexPackageName = `${packageScope}/index`

const licensesDir = resolve(import.meta.dirname, "..", "licenses")

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

export interface FontManifest extends Omit<SubmittedFont, "formatVersion"> {
  formatVersion: 1
  owner: string
  splitterVersion: number
  instruments: {
    id: string
    name: string
    format: "sf2" | "sf3"
    /** Paths in the package: the SoundFont and the JSON that describes it */
    file: string
    metadata: string
    size: number
    /** Of the SoundFont. Identifies the instrument, wherever the file is. */
    sha256: string
    /** The same for files that sound the same, whatever their names and credits */
    sound: string
    isDrum: boolean
    /** Where it was in the original SoundFont. The file itself uses 0 and 0. */
    bank: number
    program: number
  }[]
}

export const createEntries = (
  instruments: readonly SplitInstrument[],
): FontManifest["instruments"] =>
  instruments.map((i) => ({
    id: i.id,
    name: i.name,
    format: i.format,
    file: instrumentPath(i.id, i.format),
    metadata: `instruments/${i.id}.json`,
    size: i.data.length,
    sha256: sha256(i.data),
    sound: i.fingerprint.sound,
    isDrum: i.isDrum,
    bank: i.bank,
    program: i.program,
  }))

export function createManifest(
  owner: string,
  font: SubmittedFont,
  instruments: readonly SplitInstrument[],
): FontManifest {
  return {
    ...font,
    owner,
    splitterVersion,
    instruments: createEntries(instruments),
  }
}

/** The SoundFont and the JSON of every instrument */
export const createInstrumentFiles = (
  entries: FontManifest["instruments"],
  instruments: readonly SplitInstrument[],
) =>
  new Map<string, string | Uint8Array>(
    entries.flatMap((entry, i) => {
      const { data, metadata } = instruments[i] as SplitInstrument
      return [
        [entry.file, data],
        [entry.metadata, `${JSON.stringify(describeFile(entry, metadata))}\n`],
      ] as const
    }),
  )

/** The files of the npm package of a SoundFont, all made by the registry. */
export async function createFontPackage(
  manifest: FontManifest,
  instruments: readonly SplitInstrument[],
  packageVersion: string,
): Promise<Map<string, string | Uint8Array>> {
  const manifestJson = toJson(manifest)
  const licenseText = await readFile(
    join(licensesDir, `${manifest.license}.txt`),
    "utf8",
  )
  const files = new Map<string, string | Uint8Array>([
    [
      "package.json",
      toJson({
        ...packageJson(fontPackageName, packageVersion),
        description: `Instruments of the SoundFont ${manifest.id}`,
        license: manifest.license,
        types: "./index.d.ts",
        // Finds the package again if a run stops after publishing
        sf1: {
          source: sourceName(manifest),
          manifestSha256: sha256(Buffer.from(manifestJson)),
        },
      }),
    ],
    ["manifest.json", manifestJson],
    ["index.js", createIndexJs(manifest)],
    ["index.d.ts", indexDts],
    ["README.md", createReadme(manifest, packageVersion)],
    ["LICENSE", `${manifest.name}\n${manifest.copyright}\n\n${licenseText}`],
    ...createInstrumentFiles(manifest.instruments, instruments),
  ])
  const size = [...files.values()].reduce((sum, f) => sum + f.length, 0)
  if (size > limits.packageBytes) {
    throw new Error(
      `the package is ${size} bytes, above the limit of ${limits.packageBytes}`,
    )
  }
  return files
}

/** Content of the JSON file next to an instrument */
const describeFile = (
  entry: FontManifest["instruments"][number],
  metadata: SplitInstrument["metadata"],
) => ({
  id: entry.id,
  name: entry.name,
  isDrum: entry.isDrum,
  format: entry.format,
  file: `${entry.id}.${entry.format}`,
  sha256: entry.sha256,
  sound: entry.sound,
  ...metadata,
})

export interface FontIndex {
  formatVersion: 1
  fonts: {
    /** The name in the registry */
    id: string
    /** Who can submit files under this name */
    owner: string
    name: string
    description: string
    author: string
    license: string
    /** The files that were submitted under this name, oldest first */
    files: {
      sourceSha256: string
      /** Maintainers of the registry recommend it. Its author has no part in that */
      isRecommended: boolean
      /** Who submitted it */
      owner: string
      splitterVersion: number
      edition?: string | undefined
      acceptedAt: string
      /** Version of @sf1/soundfonts */
      packageVersion: string
    }[]
  }[]
}

/** Records have to be in the order in which they were accepted, as loaded. */
export function createFontIndex(
  records: readonly FontRecord[],
  recommended: RecommendedFiles,
  transfers: NameTransfers,
): FontIndex {
  const fonts = Map.groupBy(
    records.filter((r) => r.removed === undefined),
    (r) => r.id,
  )
  return {
    formatVersion: 1,
    fonts: [...fonts.values()].map((files) => {
      const latest = files.at(-1) as FontRecord
      return {
        id: latest.id,
        owner: holderOf(latest.id, records, transfers)?.owner ?? latest.owner,
        name: latest.name,
        description: latest.description,
        author: latest.author,
        license: latest.license,
        files: files.map((r) => ({
          sourceSha256: r.sourceSha256,
          isRecommended: recommended.includes(sourceName(r)),
          owner: r.owner,
          splitterVersion: r.splitterVersion,
          edition: r.edition,
          acceptedAt: r.acceptedAt,
          packageVersion: r.packageVersion,
        })),
      }
    }),
  }
}

/** What the registry knows about the file with a hash */
export interface HashIndexEntry {
  name: string
  /** Name of the SoundFont, and who submitted this file */
  font: string
  owner: string
  /** Path below the addresses in registry.json. Missing if it was removed. */
  file?: string
  /** Instruments to offer instead of a removed one, most similar first */
  substitutes?: Substitute[]
}

export interface Substitute {
  sha256: string
  /** Part of the samples of the removed instrument. 1 can still sound different. */
  sharedSamples: number
  /** Only names, credits or the splitting differ */
  isSameSound: boolean
}

/**
 * Finds the file of an instrument by its sha256, for songs that name one.
 * Split by the first two digits, so that programs load little. Removed
 * instruments stay in it: a song that has one still needs its name.
 */
export function createHashIndex(records: readonly FontRecord[]) {
  const index = new Map<string, Record<string, HashIndexEntry>>()
  for (let i = 0; i < 256; i++) {
    index.set(i.toString(16).padStart(2, "0"), {})
  }
  const available = records
    .filter((r) => r.removed === undefined)
    .flatMap((r) => r.instruments)
  // The files that are available come last, and win
  const removedFirst = [...records].sort(
    (a, b) => Number(b.removed !== undefined) - Number(a.removed !== undefined),
  )
  for (const record of removedFirst) {
    for (const instrument of record.instruments) {
      const { sha256, id, name, format } = instrument
      const part = index.get(sha256.slice(0, 2)) as Record<
        string,
        HashIndexEntry
      >
      part[sha256] = {
        name,
        font: record.id,
        owner: record.owner,
        ...(record.removed === undefined
          ? {
              file: `${record.package}@${record.packageVersion}/${instrumentPath(id, format)}`,
            }
          : { substitutes: findSubstitutes(instrument, available) }),
      }
    }
  }
  return index
}

type InstrumentRecord = FontRecord["instruments"][number]

/** Below this part of shared samples, instruments have little in common */
const minSharedSamples = 0.5
const maxSubstitutes = 5

function findSubstitutes(
  wanted: InstrumentRecord,
  available: readonly InstrumentRecord[],
): Substitute[] {
  const samples = new Set(wanted.samples)
  return available
    .map(({ sha256, sound, samples: others }) => {
      const isSameSound = sound === wanted.sound
      const shared = others.filter((s) => samples.has(s)).length
      const sharedSamples = isSameSound ? 1 : shared / Math.max(samples.size, 1)
      return {
        sha256,
        sharedSamples: Math.round(sharedSamples * 1000) / 1000,
        isSameSound,
      }
    })
    .filter((s) => s.sharedSamples >= minSharedSamples)
    .sort(
      (a, b) =>
        Number(b.isSameSound) - Number(a.isSameSound) ||
        b.sharedSamples - a.sharedSamples,
    )
    .slice(0, maxSubstitutes)
}

const instrumentPath = (id: string, format: "sf2" | "sf3") =>
  `instruments/${id}.${format}`

/**
 * What a program needs to use a registry. Nothing in it is special to npm, so
 * that others can run a registry on any web server.
 */
export const registryInfo = {
  formatVersion: 1,
  name: "sf1",
  /** In front of `file` in hashes/, to be tried in this order */
  files: ["https://cdn.jsdelivr.net/npm/", "https://unpkg.com/"],
}

export function createIndexPackage(
  index: FontIndex,
  hashes: ReturnType<typeof createHashIndex>,
  packageVersion: string,
): Map<string, string> {
  return new Map([
    [
      "package.json",
      toJson({
        ...packageJson(indexPackageName, packageVersion),
        description: "List of the SoundFonts in the sf1 registry",
        license: "CC0-1.0",
      }),
    ],
    ["registry.json", toJson(registryInfo)],
    ["index.json", toJson(index)],
    ...[...hashes].map(
      ([prefix, part]) =>
        [`hashes/${prefix}.json`, `${JSON.stringify(part)}\n`] as const,
    ),
    ["index.js", `export default ${JSON.stringify(index)}\n`],
    [
      "README.md",
      `# ${indexPackageName}\n\nThe SoundFonts in the [sf1](https://github.com/sf1-registry/soundfonts) registry, as \`index.json\`. \`hashes/\` finds an instrument by the sha256 of its file.\n`,
    ],
  ])
}

/** Holds the name of the package until the first SoundFont is published */
export const createPlaceholderPackage = (): Map<string, string> =>
  new Map([
    [
      "package.json",
      toJson({
        ...packageJson(fontPackageName, "0.0.1"),
        description: "SoundFonts of the sf1 registry, one in every version",
        license: "CC0-1.0",
      }),
    ],
    ["index.js", "export const instruments = {}\n"],
    [
      "README.md",
      `# ${fontPackageName}\n\nEvery version from 1.0.0 on holds one SoundFont of the [sf1](https://github.com/sf1-registry/soundfonts) registry.\n`,
    ],
  ])

export async function writePackage(
  files: ReadonlyMap<string, string | Uint8Array>,
  outDir: string,
) {
  await rm(outDir, { recursive: true, force: true })
  for (const [path, data] of files) {
    await mkdir(dirname(join(outDir, path)), { recursive: true })
    await writeFile(join(outDir, path), data)
  }
}

const packageJson = (name: string, version: string) => ({
  name,
  version,
  keywords: ["soundfont", "sf2", "sf3", "midi", "instrument"],
  repository: {
    type: "git",
    url: "git+https://github.com/sf1-registry/soundfonts.git",
  },
  type: "module",
  main: "./index.js",
  sideEffects: false,
  publishConfig: { access: "public" },
})

// The URLs are spelled out one by one because bundlers only find assets in
// `new URL("literal", import.meta.url)`.
function createIndexJs(manifest: FontManifest) {
  const { instruments, ...font } = manifest
  const url = (path: string) =>
    `new URL(${JSON.stringify(`./${path}`)}, import.meta.url).href`
  const entries = instruments.map((instrument) => {
    const fields = JSON.stringify(instrument).slice(1, -1)
    return `  ${JSON.stringify(instrument.id)}: { ${fields}, url: ${url(instrument.file)}, metadataUrl: ${url(instrument.metadata)} },`
  })
  return [
    `export const font = ${JSON.stringify(font, null, 2)}`,
    "",
    "export const instruments = {",
    ...entries,
    "}",
    "",
  ].join("\n")
}

const indexDts = `type Range = [low: number, high: number]

/** Content of the JSON file next to each SoundFont */
export interface InstrumentMetadata {
  id: string
  name: string
  isDrum: boolean
  format: "sf2" | "sf3"
  /** Name of the SoundFont, in the same directory */
  file: string
  /** Of the SoundFont. Identifies the instrument, wherever the file is. */
  sha256: string
  /** The same for files that sound the same, whatever their names and credits */
  sound: string
  zones: {
    keyRange: Range
    velocityRange: Range
    /** Index in \`samples\` */
    sample: number
    /** The key that plays the sample at its own pitch */
    rootKey: number
    loop: "none" | "continuous" | "until-release"
    /** SoundFont 2.04 generators that differ from their default */
    generators: Record<string, number>
  }[]
  samples: {
    name: string
    /** \`ogg\` is a complete Ogg Vorbis file, \`s16le\` is mono 16-bit PCM */
    format: "ogg" | "s16le"
    /** Position in the SoundFont, in bytes */
    offset: number
    length: number
    sampleRate: number
    /** Length and loop in sample points */
    frames: number
    loopStart: number
    loopEnd: number
    /** Cents */
    pitchCorrection: number
  }[]
}

export interface Instrument {
  id: string
  name: string
  /** SoundFont 2, or the same with Ogg Vorbis samples */
  format: "sf2" | "sf3"
  /** Paths of the SoundFont and its description in the package */
  file: string
  metadata: string
  /** Addresses of the same files, next to this module */
  url: string
  metadataUrl: string
  size: number
  sha256: string
  sound: string
  isDrum: boolean
  /** Bank and program in the original SoundFont. The file itself uses 0 and 0. */
  bank: number
  program: number
}

export interface Font {
  formatVersion: 1
  owner: string
  id: string
  /** What the author calls this edition, in any form */
  edition?: string
  name: string
  description: string
  author: string
  license: string
  copyright: string
  sourceSha256: string
  /** Files are only the same if they were split by the same version */
  splitterVersion: number
}

export declare const font: Font
export declare const instruments: Record<string, Instrument>
`

/** Keeps text of a submitter from becoming Markdown or HTML */
export const escapeMarkdown = (text: string) =>
  text.replace(/[\\`*_{}[\]()<>#+\-.!|~&@:/]/g, (c) => `&#${c.charCodeAt(0)};`)

function createReadme(manifest: FontManifest, packageVersion: string) {
  const example = manifest.instruments[0]
  const url = `https://cdn.jsdelivr.net/npm/${fontPackageName}@${packageVersion}`
  return `# ${manifest.id}

${escapeMarkdown(manifest.name)} by ${escapeMarkdown(manifest.author)}: ${escapeMarkdown(manifest.description)}

Submitted by the GitHub user \`${manifest.owner}\`.

This version of the package holds one SoundFont of the [sf1](https://github.com/sf1-registry/soundfonts)
registry, split into ${manifest.instruments.length} instruments. Other versions hold other SoundFonts.

\`\`\`js
import { instruments } from "${url}/index.js"

const { url, metadataUrl } = instruments["${example?.id}"]
const file = await (await fetch(url)).arrayBuffer()
const { zones, samples } = await (await fetch(metadataUrl)).json()

// The audio of a sample, without parsing the SoundFont
const { offset, length, format } = samples[zones[0].sample]
const audio = file.slice(offset, offset + length)
\`\`\`

The format is described in the [documentation](https://github.com/sf1-registry/soundfonts/blob/main/docs/format.md).

## License

${manifest.license}. ${escapeMarkdown(manifest.copyright)}

Changes from the original: split per preset, instruments compressed to Ogg Vorbis where that
makes them smaller, presets moved to program 0. The original file has the sha256
\`${manifest.sourceSha256}\`.
`
}
