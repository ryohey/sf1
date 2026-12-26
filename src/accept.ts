import { z } from "zod"
import { type FontInfo, limits, type SubmittedFont } from "./font.ts"
import { sha256 } from "./hash.ts"
import type { NameTransfers } from "./names.ts"
import {
  createFontPackage,
  createManifest,
  fontPackageName,
} from "./package.ts"
import {
  type FontRecord,
  formatRecord,
  type RelatedFonts,
  recordSchema,
} from "./records.ts"
import {
  checkOwnership,
  checkTime,
  compareWithRecords,
  RejectedError,
  type Submitter,
} from "./review.ts"
import {
  type SplitInstrument,
  splitSoundFont,
  splitterVersion,
} from "./split.ts"
import { joinSourceParts } from "./submission.ts"

/** What a submission is checked against */
export interface Registry {
  records: readonly FontRecord[]
  transfers: NameTransfers
  now: Date
}

export interface PreparedSubmission {
  instruments: SplitInstrument[]
  record: FontRecord
  related: RelatedFonts
  packageFiles: Map<string, string | Uint8Array>
}

/**
 * The time, because the record has the version before there is a pull request
 * with a number: 1.20261225.93000 is from 09:30:00 UTC on 2026-12-25.
 */
export function packageVersionOf(acceptedAt: string): string {
  const [date = "", time = ""] = acceptedAt.split("T")
  const toNumber = (text: string) => Number(text.replace(/[-:]/g, ""))
  return `1.${toNumber(date)}.${toNumber(time.slice(0, 8))}`
}

/**
 * Splits a SoundFont and describes the result. Submitters and the registry both
 * do this, and get the same. Throws RejectedError or NeedsReviewError.
 */
export async function prepareSubmission(
  info: FontInfo,
  source: Uint8Array,
  {
    submitter,
    commit,
    acceptedAt,
    isReviewed,
  }: {
    submitter: Submitter
    commit: string
    acceptedAt: string
    /** A maintainer looked at this commit */
    isReviewed: boolean
  },
  { records, transfers, now }: Registry,
): Promise<PreparedSubmission> {
  const font: SubmittedFont = {
    formatVersion: 1,
    ...info,
    sourceSha256: sha256(source),
  }
  const packageVersion = packageVersionOf(acceptedAt)
  checkOwnership(font, submitter, records, transfers)
  checkTime(font.id, acceptedAt, packageVersion, records, now, isReviewed)

  const owner = submitter.login.toLowerCase()
  const instruments = await rejectOnError(() => splitSoundFont(source))
  const related = compareWithRecords(font, instruments, records, isReviewed)
  const packageFiles = await rejectOnError(() =>
    createFontPackage(
      createManifest(owner, font, instruments),
      instruments,
      packageVersion,
    ),
  )
  return {
    instruments,
    packageFiles,
    related,
    record: {
      ...font,
      splitterVersion,
      owner,
      ownerId: submitter.id,
      commit,
      acceptedAt,
      package: fontPackageName,
      packageVersion,
      instruments: instruments.map((i) => ({
        id: i.id,
        name: i.name,
        format: i.format,
        sha256: sha256(i.data),
        sound: i.fingerprint.sound,
        samples: i.fingerprint.samples,
      })),
    },
  }
}

/** Reads the record of a submission, which may contain anything. */
export function parseSubmittedRecord(data: Uint8Array): FontRecord {
  if (data.length > limits.recordBytes) {
    throw new RejectedError("the record is too large")
  }
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data))
  } catch {
    throw new RejectedError("the record is not JSON")
  }
  const result = recordSchema.safeParse(value)
  if (!result.success) {
    throw new RejectedError(`the record: ${z.prettifyError(result.error)}`)
  }
  return result.data
}

/**
 * Does the work of the submitter again and compares. What is published comes
 * from here, and what is merged is the same to the byte.
 */
export async function verifySubmission(
  recordData: Uint8Array,
  sourceParts: ReadonlyMap<string, Uint8Array>,
  { submitter, isReviewed }: { submitter: Submitter; isReviewed: boolean },
  registry: Registry,
): Promise<PreparedSubmission> {
  const claimed = parseSubmittedRecord(recordData)
  if (claimed.owner !== submitter.login.toLowerCase()) {
    throw new RejectedError(
      `the record says "${claimed.owner}", but the pull request is from "${submitter.login}"`,
    )
  }
  if (claimed.splitterVersion !== splitterVersion) {
    throw new RejectedError(
      `it was split by version ${claimed.splitterVersion} instead of ${splitterVersion}. Update your copy of the repository with "git pull && pnpm install".`,
    )
  }
  const source = await rejectOnError(() =>
    joinSourceParts(sourceParts, claimed.sourceSha256),
  )
  const { id, edition, name, description, author, license, copyright } = claimed
  const prepared = await prepareSubmission(
    {
      id,
      ...(edition === undefined ? {} : { edition }),
      name,
      description,
      author,
      license,
      copyright,
    },
    source,
    {
      submitter,
      commit: claimed.commit,
      acceptedAt: claimed.acceptedAt,
      isReviewed,
    },
    registry,
  )
  const { record } = prepared
  if (!Buffer.from(formatRecord(record)).equals(recordData)) {
    throw new RejectedError(describeDifference(claimed, record))
  }
  return prepared
}

function describeDifference(claimed: FontRecord, actual: FontRecord): string {
  if (claimed.instruments.length !== actual.instruments.length) {
    return `the record has ${claimed.instruments.length} instruments, but the SoundFont has ${actual.instruments.length}`
  }
  const different = actual.instruments.find(
    (instrument, i) =>
      JSON.stringify(instrument) !== JSON.stringify(claimed.instruments[i]),
  )
  return different === undefined
    ? "the record is not what the command line tool writes"
    : `splitting the SoundFont again gives another "${different.id}" than the record says. Update your copy of the repository with "git pull && pnpm install".`
}

/** Whatever goes wrong with the files of a submitter is a reason to reject. */
async function rejectOnError<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    throw new RejectedError((e as Error).message)
  }
}
