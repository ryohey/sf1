// Finishes a pull request: records what was published, comments and closes.
// Usage: main-record.ts <result.json>
import { existsSync } from "node:fs"
import { appendFile, readFile } from "node:fs/promises"
import { packageVersionOf } from "../accept.ts"
import { fontPackageName } from "../package.ts"
import {
  type FontRecord,
  recordPath,
  referenceOf,
  saveRecord,
} from "../records.ts"
import {
  commentOnAccepted,
  commentOnRejected,
  commentOnReview,
} from "./comments.ts"
import { requireEnv } from "./env.ts"
import { commitRecord } from "./git.ts"
import { createGitHub } from "./github.ts"
import {
  pullRequestSchema,
  resultSchema,
  type SelectedPullRequest,
} from "./result.ts"
import { reviewLabel } from "./select.ts"

const resultPath = process.argv[2] ?? "result.json"
const pullRequest = pullRequestSchema.parse(
  JSON.parse(requireEnv("PULL_REQUEST")),
)
const isPublished = process.env.PUBLISH_RESULT === "success"
const { number, commit } = pullRequest
const github = createGitHub(
  requireEnv("GITHUB_REPOSITORY"),
  requireEnv("GITHUB_TOKEN"),
)

const askForReview = async (message: string) => {
  // The label comes first: without it the next run would start over
  await github.addLabel(number, reviewLabel)
  await github.comment(number, commentOnReview(message, number, commit))
}

if (!existsSync(resultPath)) {
  await askForReview("The run failed before there was a result.")
} else {
  const result = resultSchema.parse(
    JSON.parse(await readFile(resultPath, "utf8")),
  )
  if (result.status === "rejected") {
    await github.comment(number, commentOnRejected(result.message))
    await github.close(number)
  } else if (result.status === "review") {
    await askForReview(result.message)
  } else if (!isPublished) {
    await askForReview("The package could not be published.")
  } else {
    const { record } = result
    checkRecord(record, pullRequest)
    await saveRecord(".", record)
    commitRecord(recordPath(record), `Add ${referenceOf(record)} (#${number})`)
    await appendFile(requireEnv("GITHUB_OUTPUT"), "recorded=true\n")
    await github.comment(number, commentOnAccepted(record))
    await github.close(number)
  }
}

/** The record comes out of the sandbox, the pull request does not. */
function checkRecord(record: FontRecord, expected: SelectedPullRequest) {
  if (
    record.pullRequest !== expected.number ||
    record.commit !== expected.commit ||
    record.ownerId !== expected.accountId ||
    record.owner !== expected.login.toLowerCase() ||
    record.package !== fontPackageName ||
    record.packageVersion !== packageVersionOf(expected.number) ||
    existsSync(recordPath(record))
  ) {
    throw new Error("The record does not belong to the pull request")
  }
}
