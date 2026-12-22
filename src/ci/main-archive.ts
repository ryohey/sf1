// Stores official SoundFonts in GitHub releases, next to the copies on npm.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadOfficial } from "../official.ts"
import { type FontRecord, loadRecords, referenceOf } from "../records.ts"
import { readSubmission } from "../submission.ts"
import { checkArchive, releaseTagOf } from "./archive.ts"
import { requireEnv } from "./env.ts"
import { createGitHub } from "./github.ts"
import { listDirectory } from "./select.ts"

const github = createGitHub(
  requireEnv("GITHUB_REPOSITORY"),
  requireEnv("GITHUB_TOKEN"),
)
const records = await loadRecords(".")
const references = new Set(Object.values(await loadOfficial(".", records)))
for (const record of records) {
  if (references.has(referenceOf(record))) {
    await archive(record)
  }
}

async function archive(record: FontRecord) {
  const tag = releaseTagOf(record)
  if (await github.hasRelease(tag)) {
    console.log(`${tag} is archived already`)
    return
  }
  const source = await downloadSource(record)
  const dir = await mkdtemp(join(tmpdir(), "sf1-archive-"))
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, { cwd: dir, encoding: "utf8" }).trim()

  const spec = `${record.package}@${record.packageVersion}`
  const [{ filename }] = JSON.parse(
    run("npm", ["pack", spec, "--json", "--ignore-scripts"]),
  )
  run("tar", ["-xzf", filename])
  checkArchive(record, source, (id) => {
    const path = join(dir, "package/instruments", id)
    return readFileSync(
      existsSync(`${path}.sf2`) ? `${path}.sf2` : `${path}.sf3`,
    )
  })

  const sourceName = `${record.id}-${record.version}.original.sf2`
  await writeFile(join(dir, sourceName), source)
  run("gh", [
    ...["release", "create", tag, sourceName, filename],
    ...["--repo", requireEnv("GITHUB_REPOSITORY"), "--target", "main"],
    ...["--title", referenceOf(record), "--latest=false"],
    ...[
      "--notes",
      `Copy of \`${spec}\` and of the SoundFont it was made from.`,
    ],
  ])
  console.log(`Archived ${tag}`)
}

async function downloadSource({ commit, owner, id }: FontRecord) {
  const entries = await listDirectory(github, commit, [
    "submissions",
    owner,
    id,
  ])
  const files = new Map<string, Uint8Array>()
  for (const entry of entries ?? []) {
    files.set(entry.path, await github.getBlob(entry.sha))
  }
  return readSubmission(files).source
}
