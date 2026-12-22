import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { FontDefinition } from "./definition.ts"
import { createManifest, type FontManifest, packageScope } from "./manifest.ts"
import { buildInfo } from "./registry.ts"
import type { SplitInstrument } from "./split.ts"

/** jsDelivr refuses npm packages above 150 MB */
export const maxPackageSize = 140 * 1024 * 1024

export const repositoryUrl = "git+https://github.com/ryohey/sf1.git"

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** Writes the npm package of a SoundFont into `outDir`, replacing it. */
export async function writeFontPackage(
  definition: FontDefinition,
  instruments: readonly SplitInstrument[],
  outDir: string,
): Promise<FontManifest> {
  const manifest = createManifest(definition, instruments)
  const size = manifest.instruments.reduce((sum, i) => sum + i.size, 0)
  if (size > maxPackageSize) {
    throw new Error(
      `${definition.id} is ${size} bytes when split, above the limit of ${maxPackageSize}`,
    )
  }

  await rm(outDir, { recursive: true, force: true })
  await mkdir(join(outDir, "instruments"), { recursive: true })
  const files: Record<string, string | Uint8Array> = {
    "package.json": toJson({
      ...createPackageJson(manifest),
      sf1: buildInfo(definition),
    }),
    "manifest.json": toJson(manifest),
    "index.js": createIndexJs(manifest),
    "index.d.ts": indexDts,
    "README.md": createReadme(manifest),
    LICENSE: definition.licenseText,
  }
  manifest.instruments.forEach((entry, i) => {
    const { data, metadata } = instruments[i] as SplitInstrument
    files[entry.file] = data
    files[entry.metadata] = `${JSON.stringify({
      id: entry.id,
      name: entry.name,
      isDrum: entry.isDrum,
      format: entry.format,
      file: `${entry.id}.${entry.format}`,
      ...metadata,
    })}\n`
  })
  for (const [path, data] of Object.entries(files)) {
    await writeFile(join(outDir, path), data)
  }
  return manifest
}

function createPackageJson(manifest: FontManifest) {
  return {
    name: `${packageScope}/${manifest.id}`,
    version: manifest.version,
    description: `${manifest.name} SoundFont, one file per instrument`,
    keywords: ["soundfont", "sf2", "sf3", "midi", "instrument"],
    license: manifest.license,
    author: manifest.author,
    homepage: manifest.homepage,
    repository: {
      type: "git",
      url: repositoryUrl,
      directory: `fonts/${manifest.id}`,
    },
    type: "module",
    sideEffects: false,
    exports: {
      ".": { types: "./index.d.ts", default: "./index.js" },
      "./manifest.json": "./manifest.json",
      "./instruments/*": "./instruments/*",
      "./package.json": "./package.json",
    },
    files: ["index.js", "index.d.ts", "manifest.json", "instruments"],
    publishConfig: { access: "public" },
  }
}

// The URLs are spelled out one by one because bundlers only find assets in
// `new URL("literal", import.meta.url)`.
function createIndexJs(manifest: FontManifest) {
  const { instruments, ...font } = manifest
  const entries = instruments.map((instrument) => {
    const fields = JSON.stringify(instrument).slice(1, -1)
    const url = (path: string) =>
      `new URL(${JSON.stringify(`./${path}`)}, import.meta.url).href`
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
    /** Length and loop in sample points. Compressed audio has silence after it. */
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
  isDrum: boolean
  /** Bank and program in the original SoundFont. The file itself uses 0 and 0. */
  bank: number
  program: number
}

export interface Font {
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
}

export declare const font: Font
export declare const instruments: Record<string, Instrument>
`

function createReadme(manifest: FontManifest) {
  const name = `${packageScope}/${manifest.id}`
  const example = manifest.instruments[0]
  const url = `https://cdn.jsdelivr.net/npm/${name}@${manifest.version}`
  return `# ${name}

${manifest.description}

The SoundFont "${manifest.name}" by ${manifest.author}, split by
[sf1](https://github.com/ryohey/sf1) into one file per instrument.

\`\`\`js
import { instruments } from "${url}/index.js"

const { url, metadataUrl } = instruments["${example?.id}"]
const file = await (await fetch(url)).arrayBuffer()
const { zones, samples } = await (await fetch(metadataUrl)).json()

// The audio of a sample, without parsing the SoundFont
const { offset, length, format } = samples[zones[0].sample]
const audio = file.slice(offset, offset + length)
\`\`\`

Every instrument has two files:

- \`${example?.file}\`: a complete SoundFont, for any synthesizer. Small instruments are SF2,
  the others SF3, which is SF2 with Ogg Vorbis samples.
- \`${example?.metadata}\`: its key and velocity zones, envelopes, loops and the
  position of every sample, for JavaScript. Modulators are only in the SoundFont.

\`manifest.json\` lists the ${manifest.instruments.length} instruments. Each SoundFont holds one preset at bank 0,
program 0 (drum kits: the drum bank, program 0).

## License

${manifest.license}. ${manifest.copyright}

Changes from the original: split per preset, instruments compressed to Ogg Vorbis where
that makes them smaller, presets moved to program 0. The original file is at
<${manifest.source.url}> (sha256 \`${manifest.source.sha256}\`).
`
}
