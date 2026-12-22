/** Where the audio of a sample is in an SF3 file */
export interface SampleLocation {
  name: string
  /** `ogg` is a complete Ogg Vorbis file, `s16le` is mono 16-bit PCM */
  format: "ogg" | "s16le"
  /** Position in the SF3 file, in bytes */
  offset: number
  length: number
}

const compressedFlag = 0x10
const sampleHeaderSize = 46

/** Reads the sample positions from the bytes of an SF3 file. */
export function locateSamples(data: Uint8Array): SampleLocation[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const smpl = findChunk(view, "sdta", "smpl")
  const shdr = findChunk(view, "pdta", "shdr")
  // The last header only marks the end of the list
  const count = shdr.size / sampleHeaderSize - 1

  return Array.from({ length: count }, (_, i) => {
    const header = shdr.start + i * sampleHeaderSize
    const start = view.getUint32(header + 20, true)
    const end = view.getUint32(header + 24, true)
    const isOgg = (view.getUint16(header + 44, true) & compressedFlag) !== 0
    // SF3 counts compressed samples in bytes and the others in sample points
    const unit = isOgg ? 1 : 2
    return {
      name: readText(view, header, 20),
      format: isOgg ? "ogg" : "s16le",
      offset: smpl.start + start * unit,
      length: (end - start) * unit,
    }
  })
}

function findChunk(view: DataView, listType: string, id: string) {
  // Skip "RIFF", the size and "sfbk"
  for (const list of chunks(view, 12, view.byteLength)) {
    if (list.id === "LIST" && readText(view, list.start, 4) === listType) {
      for (const chunk of chunks(
        view,
        list.start + 4,
        list.start + list.size,
      )) {
        if (chunk.id === id) {
          return chunk
        }
      }
    }
  }
  throw new Error(`The SF3 file has no ${id} chunk`)
}

function* chunks(view: DataView, from: number, to: number) {
  let position = from
  while (position + 8 <= to) {
    const size = view.getUint32(position + 4, true)
    yield { id: readText(view, position, 4), start: position + 8, size }
    // Chunks are padded to an even size
    position += 8 + size + (size % 2)
  }
}

function readText(view: DataView, start: number, length: number) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + start, length)
  const end = bytes.indexOf(0)
  return Buffer.from(end === -1 ? bytes : bytes.subarray(0, end)).toString(
    "latin1",
  )
}
