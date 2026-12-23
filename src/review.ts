import type { SubmittedFont } from "./font.ts"
import { limits } from "./font.ts"
import { holderOf, type NameTransfers } from "./names.ts"
import { type FontRecord, samplesOf, shortName } from "./records.ts"
import { type SplitInstrument, splitterVersion } from "./split.ts"

export interface Submitter {
  login: string
  id: number
}

/** The submission breaks a rule. The message is shown to the submitter. */
export class RejectedError extends Error {}

/** A person has to decide. The message is shown to the submitter. */
export class NeedsReviewError extends Error {}

/** Parts of the samples above which another license needs an explanation */
const suspiciousOverlap = 0.1

/** Checks what can be told before the SoundFont is read. */
export function checkOwnership(
  owner: string,
  font: Pick<SubmittedFont, "id" | "sourceSha256">,
  submitter: Submitter,
  records: readonly FontRecord[],
  transfers: NameTransfers,
) {
  if (owner !== submitter.login.toLowerCase()) {
    throw new RejectedError(
      `the directory is "${owner}", but the pull request is from "${submitter.login}"`,
    )
  }
  const holder = holderOf(font.id, records, transfers)
  if (holder !== undefined && holder.ownerId !== submitter.id) {
    throw new RejectedError(
      `the name "${font.id}" is taken by ${holder.owner}. Choose another one, or open an issue if it should be yours.`,
    )
  }
  const isSame = (r: FontRecord) =>
    r.id === font.id && r.sourceSha256 === font.sourceSha256
  // Another splitter makes other files, which are published next to the old ones
  if (
    records.some(
      (r) =>
        isSame(r) &&
        (r.removed !== undefined || r.splitterVersion >= splitterVersion),
    )
  ) {
    throw new RejectedError(`this file is in ${font.id} already`)
  }
}

export function isOverDailyLimit(
  submitter: Submitter,
  records: readonly FontRecord[],
  now: Date,
) {
  const since = now.getTime() - 24 * 60 * 60 * 1000
  const recent = records.filter(
    (r) => r.ownerId === submitter.id && Date.parse(r.acceptedAt) > since,
  )
  return recent.length >= limits.submissionsPerDay
}

/**
 * Compares the content with every other SoundFont in the registry. Forks are
 * welcome, copies are not.
 */
export function compareWithRecords(
  font: Pick<SubmittedFont, "id" | "license">,
  instruments: readonly SplitInstrument[],
  records: readonly FontRecord[],
  isReviewed: boolean,
): FontRecord["related"] {
  const sounds = instruments.map((i) => i.fingerprint.sound)
  const samples = new Set(instruments.flatMap((i) => i.fingerprint.samples))
  const others = records.filter((r) => r.id !== font.id)

  const related = new Map<string, number>()
  for (const other of others) {
    const otherSounds = new Set(other.instruments.map((i) => i.sound))
    if (sounds.every((sound) => otherSounds.has(sound))) {
      throw new RejectedError(
        `every instrument is already in ${shortName(other)}. If you made this SoundFont and the other one is a copy, please open an issue.`,
      )
    }
    const otherSamples = samplesOf(other)
    const shared = [...otherSamples].filter((s) => samples.has(s)).length
    if (shared === 0) {
      continue
    }
    // Of both, so that a copy cannot hide among other samples
    const part = shared / samples.size
    const overlap = Math.max(part, shared / otherSamples.size)
    if (
      overlap >= suspiciousOverlap &&
      other.license !== font.license &&
      !isReviewed
    ) {
      throw new NeedsReviewError(
        `${shared} of its ${samples.size} samples are also in ${shortName(other)}, which has the license ${other.license} instead of ${font.license}`,
      )
    }
    related.set(other.id, Math.max(related.get(other.id) ?? 0, part))
  }
  return [...related]
    .map(([name, part]) => ({
      font: name,
      sharedSamples: Math.round(part * 1000) / 1000,
    }))
    .sort((a, b) => b.sharedSamples - a.sharedSamples)
    .slice(0, 20)
}
