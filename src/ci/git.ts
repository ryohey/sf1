import { execFileSync } from "node:child_process"

/** Commits a new file and pushes it to main. */
export function commitRecord(path: string, message: string) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { stdio: "inherit" })
  git("config", "user.name", "github-actions[bot]")
  git(
    "config",
    "user.email",
    "41898282+github-actions[bot]@users.noreply.github.com",
  )
  git("add", "--", path)
  git("commit", "-m", message)
  // Somebody may have pushed since the checkout
  git("pull", "--rebase", "origin", "main")
  git("push", "origin", "HEAD:main")
}
