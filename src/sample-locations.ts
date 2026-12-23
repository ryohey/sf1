import { findChunk, readText } from "./riff.ts"

/** Where the audio of a sample is in a SoundFont file */
export interface SampleLocation {
  name: string
  /** `ogg` is a complete Ogg Vorbis file, `s16le` is mono 16-bit PCM */
  format: "ogg" | "s16le"
  /** Position in the file, in bytes */
  offset: number
  length: number
}

const compressedFlag = 0x10
const sampleHeaderSize = 46

/** Reads the sample positions from the bytes of a SoundFont. */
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
