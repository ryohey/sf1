import { fontPackageName } from "../package.ts"
import { type FontRecord, shortName } from "../records.ts"
import {
  commentOnAccepted,
  commentOnRejected,
  commentOnReview,
} from "./comments.ts"
import type { GitHub } from "./github.ts"
import type { Result, SelectedPullRequest } from "./result.ts"
import { reviewLabel, submissionLabel } from "./select.ts"

/** Returns whether the pull request was merged. */
export async function finish(
  github: GitHub,
  pullRequest: SelectedPullRequest,
  /** Null if the run failed before there was one */
  result: Result | null,
  isPublished: boolean,
): Promise<boolean> {
  const { number, commit } = pullRequest
  const askForReview = async (message: string) => {
    // The label comes first: without it the next run would start over
    await github.addLabel(number, reviewLabel)
    await github.comment(number, commentOnReview(message, number, commit))
    return false
  }

  if (result === null) {
    return askForReview("The run failed before there was a result.")
  }
  if (result.status === "rejected") {
    await github.comment(number, commentOnRejected(result.message))
    await github.close(number)
    return false
  }
  if (result.status === "review") {
    return askForReview(result.message)
  }
  if (!isPublished) {
    return askForReview("The package could not be published.")
  }
  const { record, related } = result
  checkRecord(record, pullRequest)
  // The label comes first: without it the submitter would count as somebody
  // whose change of the registry was merged
  await github.addLabel(number, submissionLabel)
  try {
    await github.squash(
      number,
      commit,
      `Add ${shortName(record)} (#${number})`,
      // Instead of the messages in the pull request, which can say anything
      `The original SoundFont is in ${record.commit}.`,
    )
  } catch (e) {
    console.error(e)
    return askForReview(
      "The package is published, but the pull request could not be merged. It may have new commits.",
    )
  }
  // It is merged, so the index has to follow whatever happens here
  await github
    .comment(number, commentOnAccepted(record, related))
    .catch(console.error)
  // The pull request keeps the commits, also the one with the SoundFont
  await github.deleteBranch(number, commit).catch(console.error)
  return true
}

/** The record comes out of the sandbox, the pull request does not. */
function checkRecord(record: FontRecord, expected: SelectedPullRequest) {
  if (
    record.ownerId !== expected.accountId ||
    record.owner !== expected.login.toLowerCase() ||
    record.package !== fontPackageName ||
    record.packageVersion !== expected.packageVersion
  ) {
    throw new Error("The record does not belong to the pull request")
  }
}
