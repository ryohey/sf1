// Verifies a submission. Runs in a sandbox: see scripts/verify-in-sandbox.sh.
// Usage: main-verify.ts <work directory>
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { verifySubmission } from "../accept.ts"
import { loadTransfers } from "../names.ts"
import { writePackage } from "../package.ts"
import { loadRecords } from "../records.ts"
import { NeedsReviewError, RejectedError } from "../review.ts"
import type { Result } from "./result.ts"
import { readWork } from "./work.ts"

const workDir = process.argv[2] ?? "work"
const outDir = join(workDir, "out")
const { pullRequest, submission } = await readWork(workDir)
const registry = {
  records: await loadRecords("."),
  transfers: await loadTransfers("."),
  now: new Date(),
}
// From here on, a crash is the fault of the submission
await writeFile(join(outDir, "started"), "")

const verify = async (): Promise<Result> => {
  try {
    const { record, related, packageFiles } = await verifySubmission(
      submission.record,
      submission.sourceParts,
      {
        submitter: { login: pullRequest.login, id: pullRequest.accountId },
        isReviewed: pullRequest.isReviewed,
      },
      registry,
    )
    await writePackage(packageFiles, join(outDir, "package"))
    return { status: "accepted", record, related }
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
