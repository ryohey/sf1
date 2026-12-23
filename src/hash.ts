import { createHash } from "node:crypto"
import type { BasicSample } from "spessasynth_core"

export const sha256 = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex")

/** Identifies the audio of a sample, in the form that it is stored in */
export function hashRawData(sample: BasicSample) {
  const raw = sample.getRawData()
  return sha256(
    raw === undefined
      ? new Uint8Array()
      : new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
  )
}
