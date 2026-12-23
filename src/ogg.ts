/**
 * Reads the length of an Ogg Vorbis stream from its pages, without decoding.
 * Throws unless the data is exactly one stream from its first to last page, so
 * nothing can hide before, between or after the pages.
 */
export function readOggLength(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let position = 0
  let sequence = 0
  let serial: number | undefined
  let frames = 0
  let ended = false

  while (position < data.length) {
    if (ended) {
      throw new Error("data after the end of the Ogg stream")
    }
    if (
      position + 27 > data.length ||
      view.getUint32(position) !== 0x4f676753
    ) {
      throw new Error("a broken Ogg page")
    }
    const flags = view.getUint8(position + 5)
    const granule = view.getBigInt64(position + 6, true)
    serial ??= view.getUint32(position + 14, true)
    if (
      view.getUint8(position + 4) !== 0 ||
      ((flags & 2) !== 0) !== (sequence === 0) ||
      view.getUint32(position + 14, true) !== serial ||
      view.getUint32(position + 18, true) !== sequence
    ) {
      throw new Error("an unexpected Ogg page")
    }
    const segments = view.getUint8(position + 26)
    const bodyStart = position + 27 + segments
    if (bodyStart > data.length) {
      throw new Error("a broken Ogg page")
    }
    const bodySize = data
      .subarray(position + 27, bodyStart)
      .reduce((sum, size) => sum + size, 0)
    if (granule > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("an Ogg stream that is too long")
    }
    // -1 marks a page on which no packet ends
    if (granule >= 0n) {
      if (Number(granule) < frames) {
        throw new Error("Ogg pages that go back in time")
      }
      frames = Number(granule)
    }
    ended = (flags & 4) !== 0
    sequence++
    position = bodyStart + bodySize
  }
  if (!ended || position !== data.length) {
    throw new Error("an incomplete Ogg stream")
  }
  return frames
}
