import type { SubmittedFont } from "./font.ts"
import { sha256 } from "./hash.ts"
import type { NameTransfers } from "./names.ts"
import {
  createFontPackage,
  createManifest,
  fontPackageName,
} from "./package.ts"
import type { FontRecord } from "./records.ts"
import {
  checkOwnership,
  compareWithRecords,
  RejectedError,
  type Submitter,
} from "./review.ts"
import {
  type SplitInstrument,
  splitSoundFont,
  splitterVersion,
} from "./split.ts"
import { readSubmission } from "./submission.ts"

export interface SubmissionContext {
  /** The directory in submissions/ */
  owner: string
  submitter: Submitter
  pullRequest: number
  commit: string
  records: readonly FontRecord[]
  transfers: NameTransfers
  /** A maintainer looked at this commit */
  isReviewed: boolean
  now: Date
}

export interface AcceptedSubmission {
  font: SubmittedFont
  instruments: SplitInstrument[]
  record: FontRecord
  packageFiles: Map<string, string | Uint8Array>
}

/** One per pull request, so a run that stopped half-way finds its package. */
export const packageVersionOf = (pullRequest: number) => `1.${pullRequest}.0`

/**
 * Turns the files of a submission into a package. Nothing in the package is a
 * file of the submitter: the instruments are split from the SoundFont here.
 * Throws RejectedError or NeedsReviewError.
 */
export async function acceptSubmission(
  files: ReadonlyMap<string, Uint8Array>,
  context: SubmissionContext,
): Promise<AcceptedSubmission> {
  const { owner, submitter, records } = context
  const { font, source } = await rejectOnError(() => readSubmission(files))
  checkOwnership(owner, font, submitter, records, context.transfers)

  const instruments = await rejectOnError(() => splitSoundFont(source))
  const related = compareWithRecords(
    font,
    instruments,
    records,
    context.isReviewed,
  )
  const packageVersion = packageVersionOf(context.pullRequest)
  const packageFiles = await rejectOnError(() =>
    createFontPackage(
      createManifest(owner, font, instruments),
      instruments,
      packageVersion,
    ),
  )
  return {
    font,
    instruments,
    packageFiles,
    record: {
      ...font,
      splitterVersion,
      owner,
      ownerId: submitter.id,
      pullRequest: context.pullRequest,
      commit: context.commit,
      acceptedAt: context.now.toISOString(),
      package: fontPackageName,
      packageVersion,
      related,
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

/** Whatever goes wrong with the files of a submitter is a reason to reject. */
async function rejectOnError<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    throw new RejectedError((e as Error).message)
  }
}
