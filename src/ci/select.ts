import { packageVersionOf, parseSubmittedRecord } from "../accept.ts"
import { limits } from "../font.ts"
import { recordPath } from "../records.ts"
import { RejectedError } from "../review.ts"
import { sourceDirectory } from "../submission.ts"
import type { GitHub, PullRequest } from "./github.ts"
import type { SelectedPullRequest } from "./result.ts"

/** Pull requests with this label wait for a maintainer */
export const reviewLabel = "needs-review"
/** The registry adds it before it merges a SoundFont */
export const submissionLabel = "submission"

/** With access to the repository */
const maintainerAssociations = ["OWNER", "MEMBER", "COLLABORATOR"]

/** More than any submission needs. GitHub lists up to 250. */
const maxCommits = 20

export interface Submission {
  record: Uint8Array
  sourceParts: Map<string, Uint8Array>
}

export interface Selection {
  pullRequest: SelectedPullRequest
  /** The files, or why there is nothing to look at */
  submission: Submission | RejectedError
}

/** Finds the oldest pull request that is a submission. */
export async function selectSubmission(
  github: GitHub,
  blockedAccounts: readonly number[],
  now: Date,
): Promise<Selection | null> {
  for (const item of await github.listPullRequests()) {
    if (
      item.draft ||
      item.user === null ||
      item.labels.some((label) => label.name === reviewLabel)
    ) {
      continue
    }
    const change = await readChange(github, item)
    if (change === null || (await isOverDailyLimit(github, item, now))) {
      continue
    }
    return readSubmission(github, item, change, blockedAccounts, false)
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
  const change = await readChange(github, item)
  if (item.base.ref !== "main" || item.state !== "open" || change === null) {
    throw new Error(`#${number} is not a submission`)
  }
  return readSubmission(github, item, change, [], true)
}

/**
 * Maintainers have no limit, and neither do people who had something else than
 * a SoundFont merged: somebody looked at that. SoundFonts are merged by a
 * program, so they say nothing about their submitter.
 */
async function isOverDailyLimit(
  github: GitHub,
  { user, author_association }: PullRequest,
  now: Date,
) {
  if (user === null || maintainerAssociations.includes(author_association)) {
    return false
  }
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const merged = await github.listMergedSince(since)
  const count = merged.filter(
    (pull) =>
      pull.user?.id === user.id &&
      pull.labels.some((label) => label.name === submissionLabel),
  ).length
  return (
    count >= limits.submissionsPerDay &&
    !(
      author_association === "CONTRIBUTOR" &&
      (await github.hasMergedWithout(user.login, submissionLabel))
    )
  )
}

type Change = Awaited<ReturnType<GitHub["compareWithMain"]>>

/**
 * What a pull request changes, or null if it is not a submission but a change
 * of the registry itself, which people review. Asks for the commit and not for
 * the pull request, which can get other commits at any time.
 */
async function readChange(
  github: GitHub,
  item: PullRequest,
): Promise<Change | null> {
  const change = await github.compareWithMain(item.head.sha)
  const { files } = change
  const addsRecords =
    files.length > 0 &&
    files.every(
      (f) => f.status === "added" && f.filename.startsWith("records/"),
    )
  const hasOnlySource =
    files.length > 0 &&
    files.every((f) => f.filename.startsWith("submissions/"))
  return addsRecords || hasOnlySource ? change : null
}

/**
 * Downloads a submission as plain data: nothing is checked out, and sizes are
 * known before anything is downloaded.
 */
async function readSubmission(
  github: GitHub,
  item: PullRequest,
  { files, commits, total_commits }: Change,
  blockedAccounts: readonly number[],
  isReviewed: boolean,
): Promise<Selection> {
  if (item.user === null) {
    throw new Error(`#${item.number} has no author`)
  }
  const { login, id: accountId } = item.user
  const pullRequest: SelectedPullRequest = {
    number: item.number,
    commit: item.head.sha,
    login,
    accountId,
    isReviewed,
  }
  const reject = (message: string): Selection => ({
    pullRequest,
    submission: new RejectedError(message),
  })

  if (blockedAccounts.includes(accountId)) {
    return reject("this account cannot submit SoundFonts")
  }
  const [file] = files
  // GitHub only lists the first 300 files, so exactly one means that it is all
  if (file === undefined || files.length !== 1) {
    return reject("a pull request can only add one SoundFont")
  }
  if (!file.filename.startsWith("records/")) {
    return reject(
      "the pull request has to add a record, and not the SoundFont itself. Run the current version of the command line tool.",
    )
  }
  // Without merge commits, the files above are all that merging can change
  if (
    total_commits > maxCommits ||
    commits.length !== total_commits ||
    commits.some((c) => c.parents.length !== 1)
  ) {
    return reject(
      `the branch has merge commits or more than ${maxCommits} commits. Submit from a new branch.`,
    )
  }

  const path = file.filename.split("/")
  const recordEntry = (
    await listDirectory(github, item.head.sha, path.slice(0, -1))
  )?.find((e) => e.path === path.at(-1))
  // Symbolic links and submodules have other modes
  if (recordEntry?.type !== "blob" || recordEntry.mode !== "100644") {
    return reject("the record is not a plain file")
  }
  if ((recordEntry.size ?? Infinity) > limits.recordBytes) {
    return reject("the record is too large")
  }
  const recordData = await github.getBlob(recordEntry.sha)
  let record: ReturnType<typeof parseSubmittedRecord>
  try {
    record = parseSubmittedRecord(recordData)
  } catch (e) {
    return reject((e as Error).message)
  }
  if (
    record.packageVersion !== packageVersionOf(record.acceptedAt) ||
    recordPath(record) !== file.filename
  ) {
    return reject("the name of the file does not match the record")
  }
  if (!commits.some((c) => c.sha === record.commit)) {
    return reject(
      "the commit with the original SoundFont is not in the pull request",
    )
  }

  const entries = await listDirectory(
    github,
    record.commit,
    sourceDirectory(record.owner, record.id),
  )
  const maxFiles = Math.ceil(limits.sourceBytes / limits.sourcePartBytes)
  if (entries === null || entries.length > maxFiles) {
    return reject("the original SoundFont is missing")
  }
  if (entries.some((e) => e.type !== "blob" || e.mode !== "100644")) {
    return reject("there is something else than plain files")
  }
  const size = entries.reduce((sum, e) => sum + (e.size ?? Infinity), 0)
  if (size > limits.sourceBytes) {
    return reject(`the SoundFont is larger than ${limits.sourceBytes} bytes`)
  }
  const sourceParts = new Map<string, Uint8Array>()
  for (const entry of entries) {
    sourceParts.set(entry.path, await github.getBlob(entry.sha))
  }
  return {
    pullRequest: { ...pullRequest, packageVersion: record.packageVersion },
    submission: { record: recordData, sourceParts },
  }
}

export async function listDirectory(
  github: GitHub,
  commit: string,
  path: readonly string[],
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
