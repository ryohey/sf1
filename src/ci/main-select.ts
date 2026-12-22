// Chooses the pull request of this run and downloads its files as data.
// Usage: main-select.ts <work directory>
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import { loadRecords } from "../records.ts"
import { requireEnv } from "./env.ts"
import { createGitHub } from "./github.ts"
import type { Result } from "./result.ts"
import { selectReviewed, selectSubmission } from "./select.ts"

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
      await loadRecords("."),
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
  await mkdir(join(workDir, "in"), { recursive: true })
  await mkdir(join(workDir, "out"), { recursive: true })
  const json = JSON.stringify(pullRequest)
  await writeFile(join(workDir, "pull-request.json"), json)
  if (submission instanceof Map) {
    for (const [name, data] of submission) {
      // Names come from the submitter
      const encoded = Buffer.from(name).toString("hex")
      await writeFile(join(workDir, "in", encoded), data)
    }
  } else {
    const result: Result = { status: "rejected", message: submission.message }
    await writeFile(join(workDir, "out/result.json"), JSON.stringify(result))
  }
  await appendFile(
    requireEnv("GITHUB_OUTPUT"),
    `pull_request=${json}\nneeds_verification=${submission instanceof Map}\n`,
  )
}
