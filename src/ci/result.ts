import { z } from "zod"
import { recordSchema } from "../records.ts"

/** What the sandbox reports about a submission */
export const resultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("accepted"), record: recordSchema }),
  z.strictObject({ status: z.literal("rejected"), message: z.string() }),
  z.strictObject({ status: z.literal("review"), message: z.string() }),
])
export type Result = z.infer<typeof resultSchema>

/** The pull request that a run works on, chosen by select.ts */
export const pullRequestSchema = z.strictObject({
  number: z.int().positive(),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  login: z.string(),
  accountId: z.int().positive(),
  /** The directory in submissions/ */
  owner: z.string(),
  isReviewed: z.boolean(),
})
export type SelectedPullRequest = z.infer<typeof pullRequestSchema>
