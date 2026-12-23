export interface Chunk {
  id: string
  /** Position of the content */
  start: number
  size: number
}

export function listChunks(view: DataView, from: number, to: number): Chunk[] {
  const result: Chunk[] = []
  let position = from
  while (position + 8 <= to) {
    const size = view.getUint32(position + 4, true)
    if (position + 8 + size > to) {
      throw new Error("A chunk is larger than the file")
    }
    result.push({ id: readText(view, position, 4), start: position + 8, size })
    // Chunks are padded to an even size
    position += 8 + size + (size % 2)
  }
  return result
}

/** Finds a chunk in one of the lists of a SoundFont. */
export function findChunk(view: DataView, listType: string, id: string): Chunk {
  // Skip "RIFF", the size and "sfbk"
  for (const list of listChunks(view, 12, view.byteLength)) {
    if (list.id === "LIST" && readText(view, list.start, 4) === listType) {
      const chunk = listChunks(
        view,
        list.start + 4,
        list.start + list.size,
      ).find((c) => c.id === id)
      if (chunk !== undefined) {
        return chunk
      }
    }
  }
  throw new Error(`The SoundFont has no ${id} chunk`)
}

/** Reads text that ends at `length` or at the first zero. */
export function readText(view: DataView, start: number, length: number) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + start, length)
  const end = bytes.indexOf(0)
  return Buffer.from(end === -1 ? bytes : bytes.subarray(0, end)).toString(
    "latin1",
  )
}
