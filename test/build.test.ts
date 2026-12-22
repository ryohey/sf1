import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { BasicSoundBank, SoundBankLoader } from "spessasynth_core"
import { afterAll, beforeAll, expect, test } from "vitest"
import { parseDefinition } from "../src/definition.ts"
import { sha256 } from "../src/hash.ts"
import { writeFontPackage } from "../src/package.ts"
import { type SplitInstrument, splitSoundFont } from "../src/split.ts"
import { validateSoundFont } from "../src/validate.ts"

let source: Uint8Array
let dir: string

/** Three presets that share one long and one short sample */
async function createTestBank() {
  await BasicSoundBank.ready
  const original = SoundBankLoader.fromArrayBuffer(
    BasicSoundBank.getSampleSoundBankFile(),
  )
  const preset = original.presets[0]
  if (preset === undefined) {
    throw new Error("The sample bank is empty")
  }
  const bank = new BasicSoundBank("sf2")
  for (const [name, bankMSB, program, isGMGSDrum] of [
    ["Lead", 0, 5, false],
    ["Lead 2", 3, 7, false],
    ["Kit", 0, 8, true],
  ] as const) {
    Object.assign(bank.clonePreset(preset), {
      name,
      bankMSB,
      program,
      isGMGSDrum,
    })
  }
  const sine = (length: number) =>
    Float32Array.from({ length }, (_, i) => Math.sin(i / 20) / 2)
  bank.samples.forEach((sample, i) => {
    sample.setAudioData(sine(i === 0 ? 44100 : 500), 44100)
    sample.loopStart = 0
    sample.loopEnd = 500
  })
  return new Uint8Array(bank.writeSF2())
}

const load = (data: Uint8Array) =>
  SoundBankLoader.fromArrayBuffer(data.slice().buffer as ArrayBuffer)

beforeAll(async () => {
  source = await createTestBank()
  dir = await mkdtemp(join(tmpdir(), "sf1-"))
})

afterAll(() => rm(dir, { recursive: true, force: true }))

test("splits into standalone files at program 0", async () => {
  const instruments = await splitSoundFont(source)
  expect(
    instruments
      .map(({ data: _, metadata: __, format: ___, ...rest }) => rest)
      .toSorted((a, b) => a.id.localeCompare(b.id)),
  ).toEqual([
    { id: "kit", name: "Kit", bank: 0, program: 8, isDrum: true },
    { id: "lead", name: "Lead", bank: 0, program: 5, isDrum: false },
    { id: "lead-2", name: "Lead 2", bank: 3, program: 7, isDrum: false },
  ])
  for (const instrument of instruments) {
    const bank = load(instrument.data)
    expect(bank.presets).toHaveLength(1)
    expect(bank.presets[0]).toMatchObject({
      name: instrument.name,
      bankMSB: 0,
      program: 0,
      isDrum: instrument.isDrum,
    })
  }
})

test("compression keeps the sound of samples and pads their end", async () => {
  const [instrument] = await splitSoundFont(source)
  const samples = load(instrument?.data ?? new Uint8Array()).samples
  const longest = samples.reduce((a, b) =>
    a.sampleLength > b.sampleLength ? a : b,
  )
  expect(instrument?.data.length).toBeLessThan(44100)
  const audio = longest.getAudioData()
  // Not shorter: browsers cut the end, see paddingFrames
  expect(audio).toHaveLength(44100 + 256)
  const error = audio
    .subarray(0, 44100)
    .reduce((max, v, i) => Math.max(max, Math.abs(v - Math.sin(i / 20) / 2)), 0)
  expect(error).toBeLessThan(0.05)
})

test("compression does not mute high sounds", async () => {
  const bank = load(source)
  // Vorbis at a low quality drops everything this close to the limit
  const high = Float32Array.from({ length: 44100 }, (_, i) =>
    i % 2 === 0 ? 0.3 : -0.3,
  )
  for (const sample of bank.samples) {
    sample.setAudioData(high, 44100)
  }
  const [instrument] = await splitSoundFont(new Uint8Array(bank.writeSF2()))
  const audio = load(
    instrument?.data ?? new Uint8Array(),
  ).samples[0]?.getAudioData()
  const energy = audio?.reduce((sum, v) => sum + v * v, 0) ?? 0
  expect(energy / (44100 * 0.09)).toBeCloseTo(1, 1)
})

test("the metadata describes the SF3 file", async () => {
  for (const { data, metadata } of await splitSoundFont(source)) {
    const samples = load(data).samples
    expect(metadata.samples.map((s) => s.name)).toEqual(
      samples.map((s) => s.name),
    )
    metadata.samples.forEach((sample, i) => {
      const bytes = data.slice(sample.offset, sample.offset + sample.length)
      const frames = samples[i]?.sampleLength
      if (sample.format === "ogg") {
        expect(Buffer.from(bytes.subarray(0, 4)).toString()).toBe("OggS")
        expect(sample.frames + 256).toBe(frames)
      } else {
        const points = new Int16Array(bytes.buffer)
        expect(points).toHaveLength(frames ?? 0)
        expect((points[40] ?? 0) / 32768).toBeCloseTo(Math.sin(2) / 2, 2)
      }
    })
    expect(metadata.samples.some((s) => s.format === "ogg")).toBe(true)
    expect(metadata.zones.length).toBeGreaterThan(0)
    for (const zone of metadata.zones) {
      expect(metadata.samples[zone.sample]).toBeDefined()
    }
  }
})

test("small instruments stay SF2", async () => {
  const bank = load(source)
  for (const sample of bank.samples) {
    sample.setAudioData(new Float32Array(500).fill(0.1), 44100)
  }
  const instruments = await splitSoundFont(new Uint8Array(bank.writeSF2()))
  for (const { format, data } of instruments) {
    expect(format).toBe("sf2")
    expect(validateSoundFont(data, "sf2")).toEqual([])
  }
})

test("the validation notices broken files", async () => {
  const [instrument] = await splitSoundFont(source)
  const { data, format } = instrument as SplitInstrument
  expect(format).toBe("sf3")
  expect(validateSoundFont(data, format)).toEqual([])
  expect(validateSoundFont(data, "sf2")).not.toEqual([])
  expect(validateSoundFont(new Uint8Array(100), "sf2")).not.toEqual([])

  const ogg = Buffer.from(data).indexOf("OggS")
  const broken = data.slice()
  broken[ogg] = 0
  expect(validateSoundFont(broken, format)).toEqual([
    "sample 0: not an Ogg stream",
  ])
})

test("gives the same bytes every time", async () => {
  const hashes = async () =>
    (await splitSoundFont(source)).map((i) => sha256(i.data))
  expect(await hashes()).toEqual(await hashes())
})

test("the package can be imported and matches its manifest", async () => {
  const definition = parseDefinition(
    "test",
    JSON.stringify({
      name: "Test",
      version: "1.2.3",
      description: "A test",
      author: "Someone",
      license: "MIT",
      copyright: "Copyright Someone",
      source: { url: "https://example.com/a.sf2", sha256: sha256(source) },
    }),
    "license text",
  )
  await writeFontPackage(definition, await splitSoundFont(source), dir)

  const { font, instruments } = await import(
    /* @vite-ignore */ pathToFileURL(join(dir, "index.js")).href
  )
  expect(font).toMatchObject({ id: "test", version: "1.2.3" })
  const manifest = JSON.parse(
    await readFile(join(dir, "manifest.json"), "utf8"),
  )
  expect(manifest.instruments).toHaveLength(3)
  for (const entry of manifest.instruments) {
    const data = await readFile(new URL(instruments[entry.id].url))
    expect(data).toHaveLength(entry.size)
    expect(sha256(data)).toBe(entry.sha256)
    const metadata = JSON.parse(
      await readFile(new URL(instruments[entry.id].metadataUrl), "utf8"),
    )
    expect(metadata).toMatchObject({
      id: entry.id,
      file: `${entry.id}.${entry.format}`,
    })
  }
  expect(await readFile(join(dir, "LICENSE"), "utf8")).toBe("license text")
})
