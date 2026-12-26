// Writes the work directory that main-select.ts leaves for the sandbox.
// Usage: write-submission.ts <work directory>
import { prepareSubmission } from "../src/accept.ts"
import { writeWork } from "../src/ci/work.ts"
import { loadTransfers } from "../src/names.ts"
import { formatRecord, loadRecords } from "../src/records.ts"
import { createSourceParts } from "../src/submission.ts"
import { createTestBank } from "./test-bank.ts"

const source = await createTestBank()
const now = new Date()
const { record } = await prepareSubmission(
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
    submitter: { login: "Someone", id: 1 },
    commit: "0".repeat(40),
    acceptedAt: now.toISOString(),
    isReviewed: false,
  },
  {
    records: await loadRecords("."),
    transfers: await loadTransfers("."),
    now,
  },
)
await writeWork(process.argv[2] ?? "work", {
  pullRequest: {
    number: 1,
    commit: "0".repeat(40),
    login: "Someone",
    accountId: 1,
    isReviewed: false,
    packageVersion: record.packageVersion,
  },
  submission: {
    record: Buffer.from(formatRecord(record)),
    sourceParts: createSourceParts(source),
  },
})
