import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SubmittedFont } from "./font.ts"

const upstream = "ryohey/sf1"

const run = (command: string, args: string[], cwd?: string) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "inherit"],
    ...(cwd === undefined ? {} : { cwd }),
  }).trim()

/** The GitHub account that the `gh` command is signed in to */
export function getAccount(): { login: string; id: number } {
  const { login, id } = JSON.parse(run("gh", ["api", "user"]))
  return { login, id }
}

/** Pushes a submission to a fork and opens the pull request. */
export async function submit(
  login: string,
  font: SubmittedFont,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<string> {
  const [upstreamOwner, repository] = upstream.split("/")
  if (login !== upstreamOwner) {
    run("gh", ["repo", "fork", upstream, "--clone=false"])
  }
  const branch = `submit-${font.id}-${font.version}`
  const dir = await mkdtemp(join(tmpdir(), "sf1-submit-"))
  try {
    await commitSubmission(
      dir,
      `https://github.com/${upstream}.git`,
      branch,
      login,
      font,
      files,
    )
    const git = (...args: string[]) =>
      run(
        "git",
        ["-c", "credential.helper=!gh auth git-credential", ...args],
        dir,
      )
    git(
      "push",
      "--force",
      `https://github.com/${login}/${repository}.git`,
      `HEAD:refs/heads/${branch}`,
    )
    return run("gh", [
      ...["pr", "create", "--repo", upstream, "--base", "main"],
      ...["--head", `${login}:${branch}`],
      ...[
        "--title",
        `Submit ${login.toLowerCase()}/${font.id}@${font.version}`,
      ],
      ...["--body", "Created with `sf1 submit`."],
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function commitSubmission(
  dir: string,
  upstreamUrl: string,
  branch: string,
  login: string,
  font: Pick<SubmittedFont, "id" | "version">,
  files: ReadonlyMap<string, Uint8Array>,
) {
  const git = (...args: string[]) => run("git", args, dir)
  git("init", "--quiet")
  // With its history, because a fork that is behind refuses a shallow push
  git("fetch", "--quiet", upstreamUrl, "main")
  git("checkout", "--quiet", "-b", branch, "FETCH_HEAD")
  const path = join("submissions", login.toLowerCase(), font.id)
  await mkdir(join(dir, path), { recursive: true })
  for (const [name, data] of files) {
    await writeFile(join(dir, path, name), data)
  }
  // The files must arrive as they are, whatever the user configured
  git("-c", "core.autocrlf=false", "add", "--force", "--", path)
  git("commit", "--quiet", "-m", `Submit ${font.id}@${font.version}`)
}
