import { sha256 } from "../hash.ts"
import type { FontRecord } from "../records.ts"

/** Makes sure that an archive has what was accepted, byte for byte. */
export function checkArchive(
  record: FontRecord,
  source: Uint8Array,
  readInstrument: (id: string) => Uint8Array,
) {
  if (sha256(source) !== record.sourceSha256) {
    throw new Error("The original SoundFont does not match its record")
  }
  for (const { id, sha256: expected } of record.instruments) {
    if (sha256(readInstrument(id)) !== expected) {
      throw new Error(`The instrument ${id} does not match its record`)
    }
  }
}

export const releaseTagOf = (
  record: Pick<FontRecord, "owner" | "id" | "sourceSha256">,
) => `${record.owner}/${record.id}/${record.sourceSha256.slice(0, 12)}`
