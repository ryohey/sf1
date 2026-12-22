// Writes the work directory that main-select.ts leaves for the sandbox.
// Usage: write-submission.ts <work directory>
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { SelectedPullRequest } from "../src/ci/result.ts"
import { createSubmission } from "../src/submission.ts"
import { createTestBank } from "./test-bank.ts"

const workDir = process.argv[2] ?? "work"
const pullRequest: SelectedPullRequest = {
  number: 1,
  commit: "0".repeat(40),
  login: "Someone",
  accountId: 1,
  owner: "someone",
  isReviewed: false,
}
const files = createSubmission(
  {
    id: "test",
    version: "1.0.0",
    name: "Test",
    description: "A test",
    author: "Someone",
    license: "MIT",
    copyright: "Copyright Someone",
  },
  await createTestBank(),
)
await mkdir(join(workDir, "in"), { recursive: true })
await mkdir(join(workDir, "out"), { recursive: true })
await writeFile(join(workDir, "pull-request.json"), JSON.stringify(pullRequest))
for (const [name, data] of files) {
  await writeFile(join(workDir, "in", Buffer.from(name).toString("hex")), data)
}
