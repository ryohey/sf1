import { findChunk, listChunks, readText } from "./riff.ts"

const recordSizes = {
  phdr: 38,
  pbag: 4,
  pmod: 10,
  pgen: 4,
  inst: 22,
  ibag: 4,
  imod: 10,
  igen: 4,
  shdr: 46,
}
type RecordChunk = keyof typeof recordSizes

const keyRange = 43
const velRange = 44
const instrument = 41
const sampleId = 53

/** Sample points of silence that must follow every PCM sample */
const guardPoints = 46

/**
 * Checks a file with one preset against the structure rules of the SoundFont
 * 2.04 specification (sections 4 to 7). SF3 is the same structure with
 * version 3 and Ogg Vorbis samples. Returns what is wrong.
 */
export function validateSoundFont(
  data: Uint8Array,
  format: "sf2" | "sf3",
): string[] {
  const errors: string[] = []
  const check = (ok: boolean, message: string) => {
    if (!ok) {
      errors.push(message)
    }
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (readText(view, 0, 4) !== "RIFF" || readText(view, 8, 4) !== "sfbk") {
    return ["not a RIFF sfbk file"]
  }
  check(view.getUint32(4, true) === data.length - 8, "wrong RIFF size")
  const lists = listChunks(view, 12, data.length).map((c) =>
    readText(view, c.start, 4),
  )
  check(lists.join() === "INFO,sdta,pdta", `wrong lists: ${lists.join()}`)

  const version = view.getUint16(findChunk(view, "INFO", "ifil").start, true)
  check(version === (format === "sf2" ? 2 : 3), `wrong version ${version}`)
  for (const id of ["isng", "INAM"]) {
    const { start, size } = findChunk(view, "INFO", id)
    check(size % 2 === 0 && size <= 256, `${id} has a wrong size`)
    check(view.getUint8(start + size - 1) === 0, `${id} is not terminated`)
  }

  const chunk = (id: RecordChunk) => findChunk(view, "pdta", id)
  for (const [id, size] of Object.entries(recordSizes)) {
    const chunkSize = chunk(id as RecordChunk).size
    check(chunkSize > 0 && chunkSize % size === 0, `${id} has a wrong size`)
  }
  if (errors.length > 0) {
    return errors
  }

  /** Number of records without the terminal one */
  const count = (id: RecordChunk) => chunk(id).size / recordSizes[id] - 1
  const at = (id: RecordChunk, index: number, offset: number) =>
    chunk(id).start + index * recordSizes[id] + offset
  const u16 = (id: RecordChunk, index: number, offset: number) =>
    view.getUint16(at(id, index, offset), true)
  const u32 = (id: RecordChunk, index: number, offset: number) =>
    view.getUint32(at(id, index, offset), true)

  check(count("phdr") === 1, "not exactly one preset")
  for (const [id, end] of [
    ["phdr", "EOP"],
    ["inst", "EOI"],
    ["shdr", "EOS"],
  ] as const) {
    check(
      readText(view, at(id, count(id), 0), 20) === end,
      `${id} does not end with ${end}`,
    )
  }
  check(u16("phdr", count("phdr"), 24) === count("pbag"), "wrong last preset")
  check(u16("inst", count("inst"), 20) === count("ibag"), "wrong last inst")

  for (const [bag, gen, mod, link, targets] of [
    ["pbag", "pgen", "pmod", instrument, count("inst")],
    ["ibag", "igen", "imod", sampleId, count("shdr")],
  ] as const) {
    check(u16(bag, count(bag), 0) === count(gen), `wrong last ${bag} generator`)
    check(u16(bag, count(bag), 2) === count(mod), `wrong last ${bag} modulator`)
    for (let zone = 0; zone < count(bag); zone++) {
      const start = u16(bag, zone, 0)
      const end = u16(bag, zone + 1, 0)
      const types = Array.from({ length: Math.max(0, end - start) }, (_, i) =>
        u16(gen, start + i, 0),
      )
      check(start <= end, `${bag} ${zone} is out of order`)
      check(types.indexOf(keyRange) <= 0, `${bag} ${zone}: key range not first`)
      check(
        types.indexOf(velRange) <= (types[0] === keyRange ? 1 : 0),
        `${bag} ${zone}: velocity range not before the others`,
      )
      if (types.includes(link)) {
        check(types.at(-1) === link, `${bag} ${zone}: link is not last`)
        check(u16(gen, end - 1, 2) < targets, `${bag} ${zone}: link to nothing`)
      }
    }
  }

  const smpl = findChunk(view, "sdta", "smpl")
  for (let i = 0; i < count("shdr"); i++) {
    const name = `sample ${i}`
    const start = u32("shdr", i, 20)
    const end = u32("shdr", i, 24)
    const isOgg = (u16("shdr", i, 44) & 0x10) !== 0
    check(isOgg === (format === "sf3"), `${name}: wrong compression`)
    check(u32("shdr", i, 28) <= u32("shdr", i, 32), `${name}: wrong loop`)
    check(u32("shdr", i, 36) > 0, `${name}: no sample rate`)
    if (isOgg) {
      check(start < end && end <= smpl.size, `${name}: outside of the data`)
      check(
        readText(view, smpl.start + start, 4) === "OggS",
        `${name}: not an Ogg stream`,
      )
    } else {
      const guardEnd = (end + guardPoints) * 2
      check(start <= end && guardEnd <= smpl.size, `${name}: outside the data`)
      const guard = data.subarray(smpl.start + end * 2, smpl.start + guardEnd)
      check(
        guard.every((byte) => byte === 0),
        `${name}: no silence after it`,
      )
    }
  }
  return errors
}
