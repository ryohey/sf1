import { mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { acceptSubmission } from "./accept.ts"
import { describeSoundFont } from "./describe.ts"
import { acceptedLicenses, type FontInfo } from "./font.ts"
import { loadTransfers } from "./names.ts"
import {
  createEntries,
  createInstrumentFiles,
  writePackage,
} from "./package.ts"
import { type FontRecord, loadRecords, shortName } from "./records.ts"
import { formatReference } from "./reference.ts"
import { splitSoundFont } from "./split.ts"
import { createSubmission, readSubmission } from "./submission.ts"
import { getAccount, submit } from "./submit.ts"

const usage = `Usage:
  sf1 split <file.sf2> --out <directory>
                                    Split a SoundFont for yourself, without the registry
  sf1 check <file.sf2> <options>    Do what the registry will do, without sending anything
  sf1 submit <file.sf2> <options>   Check, then open a pull request with the gh command

Options of check and submit:
  --id <id>                 Lower-case letters, digits and hyphens
  --name <name>
  --author <name>
  --license <license>       ${acceptedLicenses.join(", ")}
  --copyright <text>
  --description <text>      Optional: what it contains (default: what the SoundFont says)
  --edition <text>          Optional: what the author calls this edition, such as "v3.4 Final"

Options of check:
  --owner <login>           Your GitHub login (default: ask gh)
  --out <directory>         Write the package and the submission there
`

const root = resolve(import.meta.dirname, "..")

const string = { type: "string" } as const
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    id: string,
    edition: string,
    name: string,
    description: string,
    author: string,
    license: string,
    copyright: string,
    owner: string,
    out: string,
  },
})

async function main() {
  const [command, path, ...rest] = positionals
  if (command === "split" && path !== undefined && values.out !== undefined) {
    await splitLocally(path, values.out)
    return
  }
  if (
    (command !== "check" && command !== "submit") ||
    path === undefined ||
    rest.length > 0
  ) {
    throw new Error(usage)
  }
  const { owner, out, ...info } = values
  // The schema reports what is missing or wrong
  const source = await readFile(path)
  const description = info.description ?? describeSoundFont(source, info.name)
  const files = createSubmission({ ...info, description } as FontInfo, source)
  const { font } = readSubmission(files)
  console.log(`Description: ${font.description}`)

  const records = await loadRecords(root)
  const account =
    command === "check" && owner !== undefined
      ? { login: owner, id: accountIdOf(owner, records) }
      : getAccount()
  const { instruments, packageFiles, record } = await acceptSubmission(files, {
    owner: account.login.toLowerCase(),
    submitter: account,
    pullRequest: 1,
    commit: "0".repeat(40),
    records,
    transfers: await loadTransfers(root),
    isReviewed: false,
    now: new Date(),
  })

  for (const { id, format, data } of instruments) {
    console.log(`${id}.${format}  ${(data.length / 1024).toFixed(1)} KB`)
  }
  const total = instruments.reduce((sum, i) => sum + i.data.length, 0)
  console.log(
    `${shortName(record)}: ${instruments.length} instruments, ${(total / 1024 / 1024).toFixed(1)} MB`,
  )
  for (const { font: name, sharedSamples } of record.related) {
    console.log(
      `${Math.round(sharedSamples * 100)}% of samples also in ${name}`,
    )
  }

  if (command === "submit") {
    console.log(await submit(account.login, font, files))
  } else if (out !== undefined) {
    await writePackage(packageFiles, join(out, "package"))
    const dir = join(out, "submission")
    await mkdir(dir, { recursive: true })
    for (const [name, data] of files) {
      await writeFile(join(dir, name), data)
    }
  }
}

async function splitLocally(path: string, out: string) {
  const instruments = await splitSoundFont(await readFile(path))
  const entries = createEntries(instruments)
  // Not writePackage: the directory may have other files of the user
  for (const [file, data] of createInstrumentFiles(entries, instruments)) {
    await mkdir(out, { recursive: true })
    await writeFile(join(out, basename(file)), data)
  }
  // What people call it when they ask each other for it
  const font = basename(path, extname(path))
  for (const { name, sha256 } of entries) {
    console.log(formatReference({ sha256, title: name, font }))
  }
}

/** `check` works without gh, so the account can only come from earlier records */
const accountIdOf = (owner: string, records: readonly FontRecord[]) =>
  records.findLast((r) => r.owner === owner.toLowerCase())?.ownerId ?? 1

main().catch((e: Error) => {
  console.error(e.message)
  process.exitCode = 1
})
