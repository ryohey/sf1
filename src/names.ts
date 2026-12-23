import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { fontIdSchema, ownerSchema } from "./font.ts"
import type { FontRecord } from "./records.ts"

const holderSchema = z.strictObject({
  /** GitHub login, to show */
  owner: ownerSchema,
  /** Decides. A login can be given up and registered by someone else. */
  ownerId: z.int().positive(),
})
export type Holder = z.infer<typeof holderSchema>

/** Names that maintainers gave to someone else than the first submitter */
const transfersSchema = z.record(fontIdSchema, holderSchema)
export type NameTransfers = z.infer<typeof transfersSchema>

export const loadTransfers = async (root: string): Promise<NameTransfers> =>
  transfersSchema.parse(
    JSON.parse(await readFile(join(root, "names.json"), "utf8")),
  )

/**
 * Who can submit files under a name: whoever was first, unless maintainers
 * decided otherwise. A name is free again when all its files were removed.
 * Changing hands is harmless, because songs name files by their hash. Records
 * have to be in the order in which they were accepted, as loaded.
 */
export function holderOf(
  id: string,
  records: readonly FontRecord[],
  transfers: NameTransfers,
): Holder | undefined {
  if (Object.hasOwn(transfers, id)) {
    return transfers[id]
  }
  return records.find((r) => r.id === id && r.removed === undefined)
}
