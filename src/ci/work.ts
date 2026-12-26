// The directory through which a submission goes into the sandbox
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pullRequestSchema, type Result } from "./result.ts"
import type { Selection, Submission } from "./select.ts"

export async function writeWork(
  dir: string,
  { pullRequest, submission }: Selection,
) {
  await mkdir(join(dir, "source"), { recursive: true })
  await mkdir(join(dir, "out"), { recursive: true })
  await writeFile(join(dir, "pull-request.json"), JSON.stringify(pullRequest))
  if (submission instanceof Error) {
    const result: Result = { status: "rejected", message: submission.message }
    await writeFile(join(dir, "out/result.json"), JSON.stringify(result))
    return
  }
  await writeFile(join(dir, "record.json"), submission.record)
  for (const [name, data] of submission.sourceParts) {
    // Names come from the submitter
    const encoded = Buffer.from(name).toString("hex")
    await writeFile(join(dir, "source", encoded), data)
  }
}

export async function readWork(dir: string) {
  const sourceParts: Submission["sourceParts"] = new Map()
  for (const encoded of await readdir(join(dir, "source"))) {
    sourceParts.set(
      Buffer.from(encoded, "hex").toString(),
      await readFile(join(dir, "source", encoded)),
    )
  }
  return {
    pullRequest: pullRequestSchema.parse(
      JSON.parse(await readFile(join(dir, "pull-request.json"), "utf8")),
    ),
    submission: {
      record: await readFile(join(dir, "record.json")),
      sourceParts,
    },
  }
}
