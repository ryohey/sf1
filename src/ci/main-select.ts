// Chooses the pull request of this run and downloads its files as data.
// Usage: main-select.ts <work directory>
import { appendFile, readFile } from "node:fs/promises"
import { z } from "zod"
import { requireEnv } from "./env.ts"
import { createGitHub } from "./github.ts"
import { selectReviewed, selectSubmission } from "./select.ts"
import { writeWork } from "./work.ts"

const workDir = process.argv[2] ?? "work"
const github = createGitHub(
  requireEnv("GITHUB_REPOSITORY"),
  requireEnv("GITHUB_TOKEN"),
)
const reviewed = process.env.REVIEWED_PULL_REQUEST
const selection = reviewed
  ? await selectReviewed(
      github,
      Number(reviewed),
      requireEnv("REVIEWED_COMMIT"),
    )
  : await selectSubmission(
      github,
      z
        .strictObject({ accounts: z.array(z.int()) })
        .parse(JSON.parse(await readFile("blocked.json", "utf8"))).accounts,
      new Date(),
    )

if (selection === null) {
  console.log("No submissions")
} else {
  const { pullRequest, submission } = selection
  console.log(`#${pullRequest.number} at ${pullRequest.commit}`)
  await writeWork(workDir, selection)
  await appendFile(
    requireEnv("GITHUB_OUTPUT"),
    `pull_request=${JSON.stringify(pullRequest)}\nneeds_verification=${!(submission instanceof Error)}\n`,
  )
}
