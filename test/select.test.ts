import { expect, test } from "vitest"
import type { GitHub, PullRequest, TreeEntry } from "../src/ci/github.ts"
import { selectReviewed, selectSubmission } from "../src/ci/select.ts"
import { limits } from "../src/font.ts"
import { type FontRecord, formatRecord, recordPath } from "../src/records.ts"

const now = new Date("2026-01-01T00:00:00Z")
const sourceCommit = "a".repeat(40)
const record: FontRecord = {
  formatVersion: 1,
  owner: "alice",
  ownerId: 1,
  id: "a",
  name: "A",
  description: "A",
  author: "Alice",
  license: "MIT",
  copyright: "Alice",
  sourceSha256: "0".repeat(64),
  splitterVersion: 2,
  commit: sourceCommit,
  acceptedAt: "2026-01-01T00:00:00.000Z",
  package: "@sf1/soundfonts",
  packageVersion: "1.20260101.0",
  instruments: [],
}

const blob = (path: string, rest: Partial<TreeEntry> = {}): TreeEntry => ({
  path,
  type: "blob",
  mode: "100644",
  sha: `blob-${path}`,
  size: 10,
  ...rest,
})
const added = (filename: string) => ({ filename, status: "added" })
const linear = (sha: string) => ({ sha, parents: [{ sha: "parent" }] })

interface FakePullRequest extends Partial<PullRequest> {
  files?: { filename: string; status: string }[]
  commits?: { sha: string; parents: { sha: string }[] }[]
  /** In submissions/alice/a/ */
  sources?: TreeEntry[]
  recordEntry?: Partial<TreeEntry>
  record?: FontRecord
}

const submissionOf = (id: number, label = "submission") => ({
  user: { login: "someone", id },
  labels: [{ name: label }],
})

/** Answers like GitHub for pull requests that add the SoundFont "a" of alice */
function fakeGitHub(
  items: FakePullRequest[],
  merged: ReturnType<typeof submissionOf>[] = [],
  hasOtherMerged = false,
) {
  const downloads: string[] = []
  const all = items.map(
    ({ files, commits, sources, recordEntry, record: other, ...rest }, i) => ({
      files: files ?? [added(recordPath(record))],
      commits: commits ?? [linear(sourceCommit), linear("record")],
      sources: sources ?? [blob("source.sf2.000")],
      recordEntry: blob("1.20260101.0.json", {
        sha: `record-${i}`,
        ...recordEntry,
      }),
      record: other ?? record,
      pull: {
        number: i + 1,
        state: "open",
        draft: false,
        user: { login: "alice", id: 1 },
        author_association: "NONE",
        head: { sha: `head-${i}`, ref: "submit", repo: null },
        base: { ref: "main" },
        labels: [],
        ...rest,
      } satisfies PullRequest,
    }),
  )
  const tree = (path: string, sha: string) =>
    blob(path, { type: "tree", mode: "040000", sha })
  const at = (sha: string) => all[Number(sha.split("-")[1])]
  const github = {
    listPullRequests: async () => all.map((x) => x.pull),
    getPullRequest: async (n: number) => all[n - 1]?.pull,
    compareWithMain: async (sha: string) => {
      const { files, commits } = at(sha) as (typeof all)[number]
      return { files, commits, total_commits: commits.length }
    },
    listMergedSince: async () => merged,
    hasMergedWithout: async () => hasOtherMerged,
    getTree: async (sha: string) => {
      // The commit with the source is the same in all, so tests have one
      if (sha === sourceCommit) {
        return [tree("submissions", "owners")]
      }
      const fixed: Record<string, TreeEntry[] | undefined> = {
        owners: [tree("alice", "ids")],
        ids: [tree("a", "sources")],
        sources: all.at(-1)?.sources,
      }
      if (sha in fixed) {
        return fixed[sha]
      }
      const [kind, i] = sha.split("-")
      return {
        head: [tree("records", `records-${i}`)],
        records: [tree("a", `versions-${i}`)],
        versions: [at(sha)?.recordEntry],
      }[kind as string]
    },
    getBlob: async (sha: string) => {
      if (sha.startsWith("record-")) {
        return Buffer.from(formatRecord(at(sha)?.record as FontRecord))
      }
      downloads.push(sha)
      return new Uint8Array(1)
    },
  } as unknown as GitHub
  return { github, downloads }
}

const select = (items: FakePullRequest[], blocked: number[] = []) =>
  selectSubmission(fakeGitHub(items).github, blocked, now)

test("takes the oldest submission and skips everything else", async () => {
  const path = recordPath(record)
  const selection = await select([
    { draft: true },
    { user: null },
    { labels: [{ name: "needs-review" }] },
    { files: [] },
    { files: [added("src/cli.ts"), added(path)] },
    { files: [added(path), added(".github/workflows/accept.yml")] },
    // Corrections by maintainers
    { files: [{ filename: path, status: "modified" }] },
    { files: [{ filename: path, status: "removed" }] },
    { files: [{ filename: path, status: "renamed" }] },
    {},
  ])
  expect(selection?.pullRequest).toEqual({
    number: 10,
    commit: "head-9",
    login: "alice",
    accountId: 1,
    isReviewed: false,
    packageVersion: "1.20260101.0",
  })
  expect(selection?.submission).toMatchObject({
    record: Buffer.from(formatRecord(record)),
    sourceParts: new Map([["source.sf2.000", new Uint8Array(1)]]),
  })
  expect(await select([])).toBeNull()
})

test.each<[string, FakePullRequest]>([
  ["two SoundFonts", { files: [added("records/a/1"), added("records/b/1")] }],
  ["the SoundFont itself", { files: [added("submissions/alice/a/x")] }],
  ["another path", { files: [added("records/a/1.1.1.json")] }],
  ["a path of another id", { files: [added("records/b/1.20260101.0.json")] }],
  ["a link as the record", { recordEntry: { mode: "120000" } }],
  ["a huge record", { recordEntry: { size: 1e9 } }],
  [
    "merge commits",
    {
      commits: [
        linear(sourceCommit),
        { sha: "x", parents: [{ sha: "a" }, { sha: "b" }] },
      ],
    },
  ],
  [
    "many commits",
    { commits: Array.from({ length: 21 }, () => linear(sourceCommit)) },
  ],
  ["a commit from elsewhere", { commits: [linear("b"), linear("record")] }],
  [
    "a version that is not the time",
    { record: { ...record, acceptedAt: "2026-01-02T00:00:00.000Z" } },
  ],
  ["symbolic links", { sources: [blob("x", { mode: "120000" })] }],
  ["directories", { sources: [blob("x", { type: "tree" })] }],
  ["huge files", { sources: [blob("x", { size: 1e10 })] }],
  [
    "many files",
    { sources: Array.from({ length: 50 }, (_, i) => blob(String(i))) },
  ],
])("rejects without a download: %s", async (_, item) => {
  const { github, downloads } = fakeGitHub([item])
  const selection = await selectSubmission(github, [], now)
  expect(selection?.submission).toBeInstanceOf(Error)
  expect(downloads).toEqual([])
})

test("the daily limit is not for people whose changes somebody looked at", async () => {
  const isSelected = async (
    author_association: string,
    merged: ReturnType<typeof submissionOf>[],
    hasOtherMerged = false,
  ) => {
    const { github } = fakeGitHub(
      [{ author_association }],
      merged,
      hasOtherMerged,
    )
    return (await selectSubmission(github, [], now)) !== null
  }
  const times = (count: number, id: number, label?: string) =>
    Array.from({ length: count }, () => submissionOf(id, label))
  const full = times(limits.submissionsPerDay, 1)

  expect(await isSelected("NONE", full)).toBe(false)
  expect(await isSelected("NONE", full.slice(1))).toBe(true)
  expect(await isSelected("NONE", times(20, 2))).toBe(true)
  for (const association of ["OWNER", "MEMBER", "COLLABORATOR"]) {
    expect(await isSelected(association, full)).toBe(true)
  }
  // GitHub calls everybody with a merged SoundFont a contributor
  expect(await isSelected("CONTRIBUTOR", full, false)).toBe(false)
  expect(await isSelected("CONTRIBUTOR", full, true)).toBe(true)
})

test("rejects blocked accounts", async () => {
  expect((await select([{}], [1]))?.submission).toBeInstanceOf(Error)
})

test("a review only counts for the commit that was looked at", async () => {
  const { github } = fakeGitHub([
    { labels: [{ name: "needs-review" }] },
    { base: { ref: "other" } },
  ])
  const selection = await selectReviewed(github, 1, "head-0")
  expect(selection.pullRequest.isReviewed).toBe(true)
  await expect(selectReviewed(github, 1, "head-x")).rejects.toThrow()
  await expect(selectReviewed(github, 2, "head-1")).rejects.toThrow()
})
