// Splits a submission. Runs in a sandbox: see scripts/verify-in-sandbox.sh.
// Usage: main-verify.ts <work directory>
import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { acceptSubmission } from "../accept.ts"
import { loadTransfers } from "../names.ts"
import { writePackage } from "../package.ts"
import { loadRecords } from "../records.ts"
import { NeedsReviewError, RejectedError } from "../review.ts"
import { pullRequestSchema, type Result } from "./result.ts"

const workDir = process.argv[2] ?? "work"
const outDir = join(workDir, "out")
const pullRequest = pullRequestSchema.parse(
  JSON.parse(await readFile(join(workDir, "pull-request.json"), "utf8")),
)
const records = await loadRecords(".")
const transfers = await loadTransfers(".")
const files = new Map<string, Uint8Array>()
for (const encoded of await readdir(join(workDir, "in"))) {
  files.set(
    Buffer.from(encoded, "hex").toString(),
    await readFile(join(workDir, "in", encoded)),
  )
}
// From here on, a crash is the fault of the submission
await writeFile(join(outDir, "started"), "")

const verify = async (): Promise<Result> => {
  try {
    const { record, packageFiles } = await acceptSubmission(files, {
      owner: pullRequest.owner,
      submitter: { login: pullRequest.login, id: pullRequest.accountId },
      pullRequest: pullRequest.number,
      commit: pullRequest.commit,
      isReviewed: pullRequest.isReviewed,
      records,
      transfers,
      now: new Date(),
    })
    await writePackage(packageFiles, join(outDir, "package"))
    return { status: "accepted", record }
  } catch (e) {
    if (e instanceof RejectedError) {
      return { status: "rejected", message: e.message.slice(0, 2000) }
    }
    if (e instanceof NeedsReviewError) {
      return { status: "review", message: e.message }
    }
    throw e
  }
}
await writeFile(join(outDir, "result.json"), JSON.stringify(await verify()))
