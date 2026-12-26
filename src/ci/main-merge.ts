// Finishes a pull request: merges what was published, or says why not.
// Usage: main-merge.ts <result.json>
import { existsSync } from "node:fs"
import { appendFile, readFile } from "node:fs/promises"
import { requireEnv } from "./env.ts"
import { createGitHub } from "./github.ts"
import { finish } from "./merge.ts"
import { pullRequestSchema, resultSchema } from "./result.ts"

const resultPath = process.argv[2] ?? "result.json"
const isMerged = await finish(
  createGitHub(requireEnv("GITHUB_REPOSITORY"), requireEnv("GITHUB_TOKEN")),
  pullRequestSchema.parse(JSON.parse(requireEnv("PULL_REQUEST"))),
  existsSync(resultPath)
    ? resultSchema.parse(JSON.parse(await readFile(resultPath, "utf8")))
    : null,
  process.env.PUBLISH_RESULT === "success",
)
if (isMerged) {
  await appendFile(requireEnv("GITHUB_OUTPUT"), "merged=true\n")
}
