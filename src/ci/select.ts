import { limits, ownerSchema } from "../font.ts"
import type { FontRecord } from "../records.ts"
import { isOverDailyLimit, RejectedError } from "../review.ts"
import type { GitHub, PullRequest } from "./github.ts"
import type { SelectedPullRequest } from "./result.ts"

/** Pull requests with this label wait for a maintainer */
export const reviewLabel = "needs-review"

/**
 * People that somebody trusted before: with access to the repository, or with a
 * merged pull request. Submissions do not count, because they are not merged.
 */
const contributorAssociations = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
  "CONTRIBUTOR",
]

export interface Selection {
  pullRequest: SelectedPullRequest
  /** The files, or why there is nothing to look at */
  submission: Map<string, Uint8Array> | RejectedError
}

/** Finds the oldest pull request that is a submission. */
export async function selectSubmission(
  github: GitHub,
  records: readonly FontRecord[],
  blockedAccounts: readonly number[],
  now: Date,
): Promise<Selection | null> {
  for (const item of await github.listPullRequests()) {
    if (
      item.draft ||
      item.user === null ||
      item.labels.some((label) => label.name === reviewLabel) ||
      (!contributorAssociations.includes(item.author_association) &&
        isOverDailyLimit(item.user, records, now))
    ) {
      continue
    }
    const selection = await readPullRequest(
      github,
      item,
      blockedAccounts,
      false,
    )
    if (selection !== null) {
      return selection
    }
  }
  return null
}

/** Reads the commit that a maintainer looked at, and no other. */
export async function selectReviewed(
  github: GitHub,
  number: number,
  commit: string,
): Promise<Selection> {
  const item = await github.getPullRequest(number)
  if (item.head.sha !== commit) {
    throw new Error(`#${number} is now at ${item.head.sha}, not ${commit}`)
  }
  const selection = await readPullRequest(github, item, [], true)
  if (selection === null) {
    throw new Error(`#${number} is not a submission`)
  }
  return selection
}

/**
 * Downloads the submission of a pull request as plain data: nothing is checked
 * out, and sizes are known before anything is downloaded.
 */
async function readPullRequest(
  github: GitHub,
  item: PullRequest,
  blockedAccounts: readonly number[],
  isReviewed: boolean,
): Promise<Selection | null> {
  const paths = await github.listChangedPaths(item.number)
  if (
    item.user === null ||
    paths.length === 0 ||
    !paths.every((path) => path.startsWith("submissions/"))
  ) {
    // A change of the registry itself, which people review
    return null
  }
  const [, owner = "", id = ""] = (paths[0] as string).split("/")
  const pullRequest = {
    number: item.number,
    commit: item.head.sha,
    login: item.user.login,
    accountId: item.user.id,
    owner,
    isReviewed,
  }
  const reject = (message: string) => ({
    pullRequest,
    submission: new RejectedError(message),
  })

  if (blockedAccounts.includes(item.user.id)) {
    return reject("this account cannot submit SoundFonts")
  }
  if (!ownerSchema.safeParse(owner).success) {
    return reject("the files have to be in submissions/<your login>/<id>/")
  }
  if (!paths.every((path) => path.startsWith(`submissions/${owner}/${id}/`))) {
    return reject("a pull request can only add one SoundFont")
  }

  const entries = await listDirectory(github, item.head.sha, [
    "submissions",
    owner,
    id,
  ])
  const maxFiles = 1 + Math.ceil(limits.sourceBytes / limits.sourcePartBytes)
  if (entries === null || entries.length > maxFiles) {
    return reject("the directory does not have the files of a submission")
  }
  // Symbolic links and submodules have other modes
  if (entries.some((e) => e.type !== "blob" || e.mode !== "100644")) {
    return reject("there is something else than plain files")
  }
  const size = entries.reduce((sum, e) => sum + (e.size ?? Infinity), 0)
  if (size > limits.sourceBytes + limits.fontJsonBytes) {
    return reject(`the files are larger than ${limits.sourceBytes} bytes`)
  }
  const submission = new Map<string, Uint8Array>()
  for (const entry of entries) {
    submission.set(entry.path, await github.getBlob(entry.sha))
  }
  return {
    pullRequest,
    submission,
  }
}

export async function listDirectory(
  github: GitHub,
  commit: string,
  path: string[],
) {
  let entries = await github.getTree(commit)
  for (const name of path) {
    const next = entries.find((e) => e.path === name && e.type === "tree")
    if (next === undefined) {
      return null
    }
    entries = await github.getTree(next.sha)
  }
  return entries
}
