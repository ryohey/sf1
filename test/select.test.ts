import { expect, test } from "vitest"
import type { GitHub, PullRequest, TreeEntry } from "../src/ci/github.ts"
import { selectReviewed, selectSubmission } from "../src/ci/select.ts"
import { limits } from "../src/font.ts"
import type { FontRecord } from "../src/records.ts"

const now = new Date("2026-01-01T00:00:00Z")
const blob = (path: string, rest: Partial<TreeEntry> = {}): TreeEntry => ({
  path,
  type: "blob",
  mode: "100644",
  sha: `blob-${path}`,
  size: 10,
  ...rest,
})

interface FakePullRequest extends Partial<PullRequest> {
  paths?: string[]
  entries?: TreeEntry[]
}

/** Answers like GitHub for pull requests that add submissions/alice/a/ */
function fakeGitHub(items: FakePullRequest[]) {
  const downloads: string[] = []
  const all = items.map(({ paths, entries, ...rest }, i) => ({
    paths: paths ?? ["submissions/alice/a/font.json"],
    entries: entries ?? [blob("font.json"), blob("source.sf2.000")],
    pull: {
      number: i + 1,
      draft: false,
      changed_files: 2,
      user: { login: "alice", id: 1 },
      author_association: "NONE",
      head: { sha: `commit-${i}` },
      labels: [],
      ...rest,
    } satisfies PullRequest,
  }))
  const tree = (path: string, sha: string) =>
    blob(path, { type: "tree", mode: "040000", sha })
  const github = {
    listPullRequests: async () => all.map((x) => x.pull),
    getPullRequest: async (n: number) => all[n - 1]?.pull,
    listChangedPaths: async (n: number) => all[n - 1]?.paths,
    getTree: async (sha: string) => {
      const [kind, i] = sha.split("-")
      const next = {
        commit: tree("submissions", `owners-${i}`),
        owners: tree("alice", `ids-${i}`),
        ids: tree("a", `files-${i}`),
      }[kind as string]
      return next === undefined ? all[Number(i)]?.entries : [next]
    },
    getBlob: async (sha: string) => {
      downloads.push(sha)
      return new Uint8Array(1)
    },
  } as unknown as GitHub
  return { github, downloads }
}

const select = (items: FakePullRequest[], blocked: number[] = []) =>
  selectSubmission(fakeGitHub(items).github, [], blocked, now)

test("takes the oldest submission and skips everything else", async () => {
  const selection = await select([
    { draft: true },
    { user: null },
    { labels: [{ name: "needs-review" }] },
    { paths: ["src/cli.ts", "submissions/alice/a/font.json"] },
    {},
  ])
  expect(selection?.pullRequest).toMatchObject({ number: 5, owner: "alice" })
  expect([...(selection?.submission as Map<string, unknown>).keys()]).toEqual([
    "font.json",
    "source.sf2.000",
  ])
  expect(await select([])).toBeNull()
})

test.each<[string, FakePullRequest]>([
  [
    "two SoundFonts",
    { paths: ["submissions/alice/a/x", "submissions/bob/b/x"] },
  ],
  ["wrong place", { paths: ["submissions/x"] }],
  ["unsafe owner", { paths: ["submissions/$(id)/a/x"] }],
  ["symbolic links", { entries: [blob("font.json", { mode: "120000" })] }],
  ["directories", { entries: [blob("x", { type: "tree" })] }],
  ["huge files", { entries: [blob("x", { size: 1e10 })] }],
  [
    "many files",
    { entries: Array.from({ length: 50 }, (_, i) => blob(String(i))) },
  ],
])("rejects without a download: %s", async (_, item) => {
  const { github, downloads } = fakeGitHub([item])
  const selection = await selectSubmission(github, [], [], now)
  expect(selection?.submission).toBeInstanceOf(Error)
  expect(downloads).toEqual([])
})

test("only maintainers and contributors have no daily limit", async () => {
  const records = Array.from(
    { length: limits.submissionsPerDay },
    () => ({ ownerId: 1, acceptedAt: now.toISOString() }) as FontRecord,
  )
  const isSelected = async (author_association: string) => {
    const { github } = fakeGitHub([{ author_association }])
    return (await selectSubmission(github, records, [], now)) !== null
  }
  for (const association of [
    "OWNER",
    "MEMBER",
    "COLLABORATOR",
    "CONTRIBUTOR",
  ]) {
    expect(await isSelected(association)).toBe(true)
  }
  for (const association of [
    "NONE",
    "FIRST_TIMER",
    "FIRST_TIME_CONTRIBUTOR",
    "MANNEQUIN",
  ]) {
    expect(await isSelected(association)).toBe(false)
  }
})

test("rejects blocked accounts", async () => {
  expect((await select([{}], [1]))?.submission).toBeInstanceOf(Error)
})

test("a review only counts for the commit that was looked at", async () => {
  const { github } = fakeGitHub([{ labels: [{ name: "needs-review" }] }])
  const selection = await selectReviewed(github, 1, "commit-0")
  expect(selection.pullRequest.isReviewed).toBe(true)
  await expect(selectReviewed(github, 1, "commit-x")).rejects.toThrow()
})
