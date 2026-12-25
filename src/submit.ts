import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  type FontRecord,
  formatRecord,
  recordPath,
  shortName,
} from "./records.ts"
import type { Submitter } from "./review.ts"
import { sourceDirectory } from "./submission.ts"

const upstream = "sf1-registry/soundfonts"
const upstreamUrl = `https://github.com/${upstream}.git`

const run = (command: string, args: string[], cwd?: string, input?: string) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...(cwd === undefined ? {} : { cwd }),
    ...(input === undefined ? {} : { input }),
  }).trim()

/** The REST API, because `gh pr` needs GraphQL, which some tokens cannot use */
const api = (method: string, path: string, body?: object) =>
  JSON.parse(
    run(
      "gh",
      [
        ...["api", "--method", method, path],
        ...(body === undefined ? [] : ["--input", "-"]),
      ],
      undefined,
      body === undefined ? undefined : JSON.stringify(body),
    ),
  )

/** The GitHub account that the `gh` command is signed in to */
export function getAccount(): Submitter {
  try {
    const { login, id } = api("GET", "user")
    return { login, id }
  } catch (e) {
    throw new Error(
      (e as NodeJS.ErrnoException).code === "ENOENT"
        ? "Submitting needs the GitHub CLI: https://cli.github.com"
        : 'The GitHub CLI is not signed in. Run "gh auth login".',
    )
  }
}

/** A copy of main in which a submission is prepared */
export interface Checkout {
  dir: string
  remove: () => Promise<void>
}

/** Names can be taken since the user cloned the repository, so it is a new one. */
export async function checkOutMain(url = upstreamUrl): Promise<Checkout> {
  const dir = await mkdtemp(join(tmpdir(), "sf1-submit-"))
  const remove = () => rm(dir, { recursive: true, force: true })
  try {
    run("git", ["init", "--quiet"], dir)
    // With its history, because a fork that is behind refuses a shallow push
    run("git", ["fetch", "--quiet", url, "main"], dir)
    run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], dir)
  } catch (e) {
    await remove()
    throw e
  }
  return { dir, remove }
}

/**
 * Makes two commits. The first has the original SoundFont, for the registry to
 * check the second, which removes it again and adds the record. Merged as one,
 * they only add the record, and main stays small. Returns the record with the
 * first commit in it.
 */
export async function commitSubmission(
  dir: string,
  { login, id }: Submitter,
  record: FontRecord,
  sourceParts: ReadonlyMap<string, Uint8Array>,
): Promise<FontRecord> {
  const git = (...args: string[]) => run("git", args, dir)
  try {
    git("config", "user.email")
  } catch {
    git("config", "user.name", login)
    git("config", "user.email", `${id}+${login}@users.noreply.github.com`)
  }
  // The files must arrive as they are, whatever the user configured
  git("config", "core.autocrlf", "false")
  // Nobody could answer a question for a password here
  git("config", "commit.gpgsign", "false")

  const sourceDir = join(...sourceDirectory(record.owner, record.id))
  await mkdir(join(dir, sourceDir), { recursive: true })
  for (const [name, data] of sourceParts) {
    await writeFile(join(dir, sourceDir, name), data)
  }
  git("add", "--force", "--", sourceDir)
  git("commit", "--quiet", "-m", `Add the original file of ${record.id}`)

  const committed = { ...record, commit: git("rev-parse", "HEAD") }
  const path = recordPath(committed)
  await mkdir(dirname(join(dir, path)), { recursive: true })
  await writeFile(join(dir, path), formatRecord(committed))
  git("rm", "--quiet", "-r", "--", sourceDir)
  git("add", "--force", "--", path)
  git("commit", "--quiet", "-m", `Add ${shortName(committed)}`)
  return committed
}

/** Pushes the commits and opens a pull request. Returns its address. */
export async function openPullRequest(
  dir: string,
  { login }: Submitter,
  record: FontRecord,
  branch = `submit-${record.packageVersion}-${record.id}`,
): Promise<string> {
  const canPush = api("GET", `repos/${upstream}`).permissions?.push === true
  // Does nothing if there is a fork already
  const head: string = canPush
    ? upstream
    : api("POST", `repos/${upstream}/forks`, {}).full_name
  const push = () =>
    run(
      "git",
      [
        // Whatever helpers the user has, gh is signed in
        ...["-c", "credential.helper="],
        ...["-c", "credential.helper=!gh auth git-credential"],
        "push",
        "--quiet",
        `https://github.com/${head}.git`,
        `HEAD:refs/heads/${branch}`,
      ],
      dir,
    )
  await retry(push)
  const { html_url } = api("POST", `repos/${upstream}/pulls`, {
    title: `Add ${record.name}`,
    head: `${canPush ? upstream.split("/")[0] : login}:${branch}`,
    base: "main",
    body: describe(record),
  })
  return html_url
}

/** A new fork takes a moment until it can be used */
async function retry(action: () => void) {
  for (let attempt = 1; ; attempt++) {
    try {
      action()
      return
    } catch (e) {
      if (attempt === 4) {
        throw e
      }
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt))
    }
  }
}

const describe = (record: FontRecord) =>
  `Adds \`${shortName(record)}\` with ${record.instruments.length} instruments. Created with \`pnpm sf1\`.

The original SoundFont is in the first commit. The registry splits it again, compares the result
with the record, and merges this pull request if both are the same.`
