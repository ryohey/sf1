import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, expect, test, vi } from "vitest"
import {
  type PreparedSubmission,
  prepareSubmission,
  verifySubmission,
} from "../src/accept.ts"
import { readTypedPath } from "../src/ask.ts"
import {
  createGitHub,
  type GitHub,
  type PullRequest,
  type TreeEntry,
} from "../src/ci/github.ts"
import { finish } from "../src/ci/merge.ts"
import type { SelectedPullRequest } from "../src/ci/result.ts"
import { selectSubmission } from "../src/ci/select.ts"
import { type FontRecord, recordPath } from "../src/records.ts"
import { createSourceParts } from "../src/submission.ts"
import { checkOutMain, commitSubmission } from "../src/submit.ts"
import { createTestBank } from "./test-bank.ts"

const alice = { login: "Alice", id: 1 }
const now = new Date("2026-01-01T00:00:00Z")
const registry = { records: [], transfers: {}, now }

let root: string
let source: Uint8Array
let prepared: PreparedSubmission

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: dir, maxBuffer: 1e9 })
const lines = (output: Buffer) => output.toString().split("\n").filter(Boolean)

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "sf1-test-"))
  source = await createTestBank()
  prepared = await prepareSubmission(
    {
      id: "test",
      name: "Test",
      description: "A test",
      author: "Someone",
      license: "MIT",
      copyright: "Copyright Someone",
    },
    source,
    {
      submitter: alice,
      commit: "0".repeat(40),
      acceptedAt: now.toISOString(),
      isReviewed: false,
    },
    registry,
  )
  const main = join(root, "main")
  await mkdir(main)
  git(main, "init", "--quiet", "-b", "main")
  await writeFile(join(main, "README.md"), "sf1")
  git(main, "add", ".")
  git(
    main,
    ...["-c", "user.name=a", "-c", "user.email=a@example.com"],
    ...["-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "First"],
  )
})
afterAll(() => rm(root, { recursive: true, force: true }))

/** Answers from a real repository with one pull request */
const gitHubOf = (dir: string, base: string) =>
  ({
    listPullRequests: async (): Promise<PullRequest[]> => [
      {
        number: 1,
        state: "open",
        draft: false,
        user: alice,
        author_association: "NONE",
        head: {
          sha: git(dir, "rev-parse", "HEAD").toString().trim(),
          ref: "submit",
          repo: null,
        },
        base: { ref: "main" },
        labels: [],
      },
    ],
    listMergedSince: async () => [],
    compareWithMain: async (commit: string) => {
      const commits = lines(
        git(dir, "rev-list", "--reverse", "--parents", `${base}..${commit}`),
      ).map((line) => {
        const [sha = "", ...parents] = line.split(" ")
        return { sha, parents: parents.map((sha) => ({ sha })) }
      })
      return {
        commits,
        total_commits: commits.length,
        files: lines(git(dir, "diff", "--name-status", base, commit)).map(
          (line) => ({
            status: line.startsWith("A") ? "added" : "modified",
            filename: line.split("\t")[1] ?? "",
          }),
        ),
      }
    },
    getTree: async (sha: string) =>
      lines(git(dir, "ls-tree", "-l", sha)).map((line): TreeEntry => {
        const [mode = "", type = "", object = "", rest = ""] =
          line.split(/ +(?=.*\t)/)
        const [size, path = ""] = rest.split("\t")
        return { mode, type, sha: object, size: Number(size), path }
      }),
    getBlob: async (sha: string) =>
      new Uint8Array(git(dir, "cat-file", "blob", sha)),
  }) as unknown as GitHub

test("what the tool commits is what the registry accepts", async () => {
  const { dir, remove } = await checkOutMain(join(root, "main"))
  const base = git(dir, "rev-parse", "HEAD").toString().trim()
  const record = await commitSubmission(
    dir,
    alice,
    prepared.record,
    createSourceParts(source),
  )
  // Merging adds the record and nothing else
  expect(lines(git(dir, "diff", "--name-only", base, "HEAD"))).toEqual([
    recordPath(record),
  ])

  const selection = await selectSubmission(gitHubOf(dir, base), [], now)
  const submission = selection?.submission
  if (submission === undefined || submission instanceof Error) {
    throw submission ?? new Error("nothing was selected")
  }
  const verified = await verifySubmission(
    submission.record,
    submission.sourceParts,
    { submitter: alice, isReviewed: false },
    registry,
  )
  expect(verified.record).toEqual(record)
  await remove()
})

const pullRequest: SelectedPullRequest = {
  number: 1,
  commit: "f".repeat(40),
  login: "Alice",
  accountId: 1,
  isReviewed: false,
  packageVersion: "1.20260101.0",
}

/** Finishes a pull request, and returns what was asked of GitHub in order */
async function finishWith(
  record: FontRecord,
  isPublished = true,
  squash: () => Promise<void> = async () => {},
  deleteBranch: () => Promise<void> = async () => {},
) {
  const calls: string[] = []
  const log =
    (name: string, action = async () => {}) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args.slice(1, 3)].join(" ").split("\n")[0] ?? "")
      await action()
    }
  const isMerged = await finish(
    {
      addLabel: log("label"),
      comment: log("comment"),
      close: log("close"),
      squash: log("squash", squash),
      deleteBranch: log("delete branch", deleteBranch),
    } as unknown as GitHub,
    pullRequest,
    { status: "accepted", record, related: [] },
    isPublished,
  )
  return { calls, isMerged }
}

test("merges the commit that was verified, with a label for the daily limit", async () => {
  const { calls, isMerged } = await finishWith(prepared.record)
  expect(isMerged).toBe(true)
  expect(calls[0]).toBe("label submission")
  expect(calls[1]).toMatch(/^squash f{40} Add test@[0-9a-f]{12} \(#1\)$/)
  expect(calls[2]).toMatch(/^comment Published/)
  expect(calls[3]).toMatch(/^delete branch f{40}$/)
})

test("is merged even if the branch cannot be deleted", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const { isMerged } = await finishWith(prepared.record, true, undefined, () =>
    Promise.reject(new Error("422")),
  )
  error.mockRestore()
  expect(isMerged).toBe(true)
})

test("deletes only a branch of the registry that is at the merged commit", async () => {
  const deletedWith = async (repo: string | null, sha: string) => {
    const deleted: string[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (init.method === "DELETE") {
        deleted.push(url)
        return new Response(null, { status: 204 })
      }
      return Response.json(
        url.endsWith("/pulls/1")
          ? {
              head: {
                sha: pullRequest.commit,
                ref: "a/b#c",
                repo: repo === null ? null : { full_name: repo },
              },
            }
          : { object: { sha } },
      )
    })
    try {
      await createGitHub("sf1/registry", "token").deleteBranch(
        1,
        pullRequest.commit,
      )
    } finally {
      vi.unstubAllGlobals()
    }
    return deleted
  }
  expect(await deletedWith("sf1/registry", pullRequest.commit)).toEqual([
    "https://api.github.com/repos/sf1/registry/git/refs/heads/a/b%23c",
  ])
  expect(await deletedWith("sf1/registry", "0".repeat(40))).toEqual([])
  expect(await deletedWith("alice/registry", pullRequest.commit)).toEqual([])
  expect(await deletedWith(null, pullRequest.commit)).toEqual([])
})

test("does not merge what was not published", async () => {
  const { calls, isMerged } = await finishWith(prepared.record, false)
  expect(isMerged).toBe(false)
  expect(calls[0]).toBe("label needs-review")
  expect(calls.join()).not.toContain("squash")
})

test("asks a person if merging fails", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const { calls, isMerged } = await finishWith(prepared.record, true, () =>
    Promise.reject(new Error("409")),
  )
  error.mockRestore()
  expect(isMerged).toBe(false)
  expect(calls).toContain("label needs-review")
})

test("does not merge the record of another pull request", async () => {
  for (const change of [
    { ownerId: 2 },
    { owner: "bob" },
    { packageVersion: "1.1.1" },
  ]) {
    await expect(finishWith({ ...prepared.record, ...change })).rejects.toThrow(
      "does not belong",
    )
  }
})

test("reads paths the way terminals write dropped files", () => {
  expect(readTypedPath("/a/My\\ Font\\ \\(1\\).sf2 ")).toBe(
    "/a/My Font (1).sf2",
  )
  expect(readTypedPath("'/a/My Font.sf2'")).toBe("/a/My Font.sf2")
  expect(readTypedPath("~/a.sf2")).toBe(join(homedir(), "a.sf2"))
  expect(readTypedPath("a.sf2")).toBe("a.sf2")
})
