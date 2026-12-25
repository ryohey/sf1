import { z } from "zod"
import { recordSchema, relatedSchema } from "../records.ts"

/** What the sandbox reports about a submission */
export const resultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("accepted"),
    record: recordSchema,
    related: relatedSchema,
  }),
  z.strictObject({ status: z.literal("rejected"), message: z.string() }),
  z.strictObject({ status: z.literal("review"), message: z.string() }),
])
export type Result = z.infer<typeof resultSchema>

/** The pull request that a run works on, chosen by select.ts */
export const pullRequestSchema = z.strictObject({
  number: z.int().positive(),
  /** Head of the pull request. Only this commit is verified and merged. */
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  login: z.string(),
  accountId: z.int().positive(),
  isReviewed: z.boolean(),
  /** Missing if it was rejected before the record was read */
  packageVersion: z
    .string()
    .regex(/^1\.\d+\.\d+$/)
    .optional(),
})
export type SelectedPullRequest = z.infer<typeof pullRequestSchema>
