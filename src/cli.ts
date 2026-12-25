import { mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import * as prompts from "@clack/prompts"
import { type PreparedSubmission, prepareSubmission } from "./accept.ts"
import { askForFile, askForInfo, CancelledError, confirm } from "./ask.ts"
import { describeSoundFont } from "./describe.ts"
import { acceptedLicenses, type FontInfo, fontInfoSchema } from "./font.ts"
import { loadTransfers } from "./names.ts"
import {
  createEntries,
  createInstrumentFiles,
  writePackage,
} from "./package.ts"
import { formatRecord, loadRecords, recordPath, shortName } from "./records.ts"
import { formatReference } from "./reference.ts"
import { splitSoundFont } from "./split.ts"
import { createSourceParts } from "./submission.ts"
import {
  checkOutMain,
  commitSubmission,
  getAccount,
  openPullRequest,
} from "./submit.ts"

const usage = `Usage:
  sf1                               Add a SoundFont to the registry, step by step
  sf1 submit <file.sf2> <options>   The same, without the questions that the options answer
  sf1 check <file.sf2> <options>    Only do what the registry will do, without sending anything
  sf1 split <file.sf2> --out <directory>
                                    Split a SoundFont for yourself, without the registry

Options of submit and check:
  --id <id>                 Lower-case letters, digits and hyphens
  --name <name>
  --author <name>
  --license <license>       ${acceptedLicenses.join(", ")}
  --copyright <text>
  --description <text>      Optional: what it contains (default: what the SoundFont says)
  --edition <text>          Optional: what the author calls this edition, such as "v3.4 Final"

Options of submit:
  --yes                     Open the pull request without asking
  --branch <name>           Name of the new branch

Options of check:
  --owner <login>           Your GitHub login (default: ask gh)
  --out <directory>         Write the npm package and the record there

Without a terminal, nothing is asked: submit needs all options that are not optional, and
opens the pull request.
`

const root = resolve(import.meta.dirname, "..")
const canAsk = process.stdin.isTTY === true && process.stdout.isTTY === true

const string = { type: "string" } as const
const infoOptions = {
  id: string,
  edition: string,
  name: string,
  description: string,
  author: string,
  license: string,
  copyright: string,
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      ...infoOptions,
      owner: string,
      out: string,
      branch: string,
      yes: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  })
  const { owner, out, branch, yes, help, ...info } = values
  const [command, path, ...rest] = positionals
  if (help) {
    console.log(usage)
  } else if (process.argv.length === 2 && canAsk) {
    await submit(undefined, {}, {})
  } else if (path === undefined || rest.length > 0) {
    throw new Error(usage)
  } else if (command === "split" && out !== undefined) {
    await splitLocally(path, out)
  } else if (command === "check") {
    await check(path, info, owner, out)
  } else if (command === "submit") {
    await submit(path, info, { branch, yes })
  } else {
    throw new Error(usage)
  }
}

type GivenInfo = { [K in keyof typeof infoOptions]?: string | undefined }

/** Reports everything that is missing or wrong at once */
function parseInfo(given: GivenInfo, source: Uint8Array): FontInfo {
  const result = fontInfoSchema.safeParse({
    ...given,
    description: given.description ?? describeSoundFont(source, given.name),
  })
  if (!result.success) {
    const problems = result.error.issues.map(
      ({ path, message }) =>
        `  --${path.join(".")}: ${given[path[0] as keyof GivenInfo] === undefined ? "missing" : message}`,
    )
    throw new Error(
      `Some options are missing or wrong:\n${problems.join("\n")}`,
    )
  }
  return result.data
}

const now = () => {
  const date = new Date()
  date.setMilliseconds(0)
  return date
}

async function submit(
  givenPath: string | undefined,
  given: GivenInfo,
  { branch, yes }: { branch?: string | undefined; yes?: boolean | undefined },
) {
  const hasQuestions = canAsk && !yes
  const step = hasQuestions ? prompts.log.step : console.log
  if (hasQuestions) {
    prompts.intro("Add a SoundFont to sf1")
  }
  const submitter = getAccount()
  const path = givenPath ?? (await askForFile())
  const source = await readFile(path)
  // Before a download, so that a wrong option is reported at once
  let info = hasQuestions ? undefined : parseInfo(given, source)

  step("Getting the names that are taken")
  const checkout = await checkOutMain()
  try {
    const date = now()
    const registry = {
      records: await loadRecords(checkout.dir),
      transfers: await loadTransfers(checkout.dir),
      now: date,
    }
    if (info === undefined) {
      const { license, ...texts } = given
      const parsed = fontInfoSchema.shape.license.safeParse(license)
      info = await askForInfo(
        {
          ...(texts as Partial<FontInfo>),
          ...(parsed.success ? { license: parsed.data } : {}),
        },
        source,
        submitter,
        registry,
      )
      if (
        !(await confirm(
          `Everybody will be able to download, change and share it under ${info.license}. Are you allowed to publish it like that?`,
        ))
      ) {
        throw new CancelledError(
          "Please ask the owner of the sounds first. Nothing was sent.",
        )
      }
    }
    step("Splitting it into instruments. Large SoundFonts take some minutes")
    const prepared = await prepareSubmission(
      info,
      source,
      {
        submitter,
        commit: "0".repeat(40), // Until there is a commit
        acceptedAt: date.toISOString(),
        isReviewed: false,
      },
      registry,
    )
    const summary = `${describePrepared(prepared)}\n\nThe pull request adds one file, which lists them:\n+ ${recordPath(prepared.record)}`
    if (hasQuestions) {
      prompts.note(summary, shortName(prepared.record))
      if (!(await confirm("Commit this and open a pull request on GitHub?"))) {
        throw new CancelledError("Nothing was sent.")
      }
    } else {
      console.log(summary)
    }
    step("Uploading")
    const record = await commitSubmission(
      checkout.dir,
      submitter,
      prepared.record,
      createSourceParts(source),
    )
    const url = await openPullRequest(checkout.dir, submitter, record, branch)
    const next =
      "The registry checks it and merges it by itself, usually within some minutes."
    if (hasQuestions) {
      prompts.log.success(url)
      prompts.log.message(
        `The same without questions:\n${formatCommand(path, info)}`,
      )
      prompts.outro(next)
    } else {
      console.log(`${url}\n${next}`)
    }
  } finally {
    await checkout.remove()
  }
}

async function check(
  path: string,
  given: GivenInfo,
  owner: string | undefined,
  out: string | undefined,
) {
  const source = await readFile(path)
  const info = parseInfo(given, source)
  console.log(`Description: ${info.description}`)
  const records = await loadRecords(root)
  const submitter =
    owner === undefined
      ? getAccount()
      : {
          login: owner,
          // Works without gh, so the account can only come from earlier records
          id:
            records.findLast((r) => r.owner === owner.toLowerCase())?.ownerId ??
            1,
        }
  const date = now()
  const prepared = await prepareSubmission(
    info,
    source,
    {
      submitter,
      commit: "0".repeat(40),
      acceptedAt: date.toISOString(),
      isReviewed: false,
    },
    { records, transfers: await loadTransfers(root), now: date },
  )
  // Too large files are otherwise only found when they are sent
  createSourceParts(source)
  for (const { id, format, data } of prepared.instruments) {
    console.log(`${id}.${format}  ${formatSize(data.length)}`)
  }
  console.log(`${shortName(prepared.record)}: ${describePrepared(prepared)}`)
  if (out !== undefined) {
    await writePackage(prepared.packageFiles, join(out, "package"))
    await writeFile(join(out, "record.json"), formatRecord(prepared.record))
  }
}

const formatSize = (bytes: number) =>
  bytes < 1e6
    ? `${(bytes / 1e3).toFixed(1)} KB`
    : `${(bytes / 1e6).toFixed(1)} MB`

const maxListed = 8

function describePrepared({ instruments, related }: PreparedSubmission) {
  const total = instruments.reduce((sum, i) => sum + i.data.length, 0)
  const names = instruments.slice(0, maxListed).map((i) => i.name)
  const more = instruments.length - names.length
  return [
    `${instruments.length} instruments, ${formatSize(total)}`,
    `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    ...related.map(
      ({ font, sharedSamples }) =>
        `${Math.round(sharedSamples * 100)}% of the samples are also in ${font}`,
    ),
  ].join("\n")
}

const quote = (text: string) =>
  /^[\w./-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`

const formatCommand = (path: string, info: FontInfo) =>
  [
    "pnpm sf1 submit",
    quote(path),
    ...Object.entries(info).map(([key, value]) => `--${key} ${quote(value)}`),
    "--yes",
  ].join(" ")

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

main().catch((e: Error) => {
  if (e instanceof CancelledError) {
    prompts.cancel(e.message)
  } else {
    // What git and gh say about their own problems
    const { stderr } = e as { stderr?: string }
    console.error(stderr ? `${e.message}\n${stderr}` : e.message)
  }
  process.exitCode = 1
})
