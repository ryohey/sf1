// The questions of `sf1` for people who do not give every option
import { statSync } from "node:fs"
import { homedir } from "node:os"
import * as prompts from "@clack/prompts"
import type { Registry } from "./accept.ts"
import { describeSoundFont, readInfo } from "./describe.ts"
import { acceptedLicenses, type FontInfo, fontInfoSchema } from "./font.ts"
import { holderOf } from "./names.ts"
import type { Submitter } from "./review.ts"
import { slugify } from "./slug.ts"

/** The user pressed Ctrl+C or said no */
export class CancelledError extends Error {}

async function ask<T>(answer: Promise<T>): Promise<Exclude<T, symbol>> {
  const value = await answer
  if (prompts.isCancel(value)) {
    throw new CancelledError("Nothing was sent.")
  }
  return value as Exclude<T, symbol>
}

export const confirm = (message: string) => ask(prompts.confirm({ message }))

/** Terminals quote or escape the path of a file that is dropped on them */
export function readTypedPath(text: string): string {
  const path = text.trim()
  const quoted = /^(['"])(.*)\1$/.exec(path)?.[2]
  const plain =
    quoted ??
    (process.platform === "win32" ? path : path.replace(/\\(.)/g, "$1"))
  return plain.replace(/^~(?=[\\/])/, homedir())
}

/** Not prompts.path, which only takes paths below the current directory */
export async function askForFile() {
  const isFile = (path: string) =>
    statSync(path, { throwIfNoEntry: false })?.isFile() === true
  const text = await ask(
    prompts.text({
      message: "Which SoundFont? Type its path, or drop the .sf2 file here",
      validate: (value = "") =>
        isFile(readTypedPath(value)) ? undefined : "There is no such file",
    }),
  )
  return readTypedPath(text)
}

const licenseHints: Partial<Record<FontInfo["license"], string>> = {
  "CC0-1.0": "everybody can do everything",
  "CC-BY-4.0": "users have to name the author",
  "CC-BY-SA-4.0": "the same, and changed versions keep this license",
  "LicenseRef-GeneralUser-GS-2.0":
    "only GeneralUser GS and what is made from it",
  "LicenseRef-NTONYX-Free":
    "only the free SoundFonts of NTONYX and what is made from them",
}

/** Asks for what is missing. The SoundFont itself often has the answers. */
export async function askForInfo(
  given: Partial<FontInfo>,
  source: Uint8Array,
  submitter: Submitter,
  { records, transfers }: Registry,
): Promise<FontInfo> {
  const askForText = async (
    field: Exclude<keyof FontInfo, "license">,
    message: string,
    suggestion = "",
    check: (value: string) => string | undefined = () => undefined,
  ) => {
    const validate = (value = "") => {
      const result = fontInfoSchema.shape[field].safeParse(value.trim())
      return result.success
        ? check(value.trim())
        : result.error.issues[0]?.message
    }
    const value = given[field]
    if (value !== undefined) {
      const problem = validate(value)
      if (problem === undefined) {
        return value
      }
      prompts.log.warn(`--${field}: ${problem}`)
    }
    const text = await ask(
      prompts.text({ message, initialValue: suggestion, validate }),
    )
    return text.trim()
  }
  const firstOf = (chunk: string) => readInfo(source, chunk)[0]

  const name = await askForText(
    "name",
    "What is it called?",
    firstOf("INAM")?.slice(0, 100).trim(),
  )
  const id = await askForText(
    "id",
    "Its short name in the registry, for songs and links",
    slugify(name).slice(0, 50).replace(/-$/, ""),
    (value) => {
      const holder = holderOf(value, records, transfers)
      return holder === undefined || holder.ownerId === submitter.id
        ? undefined
        : `${holder.owner} has this name already`
    },
  )
  if (holderOf(id, records, transfers) !== undefined) {
    prompts.log.info(
      `You have "${id}" already. This becomes its latest file, and the old ones stay.`,
    )
  }
  const description = await askForText(
    "description",
    "What is in it? One line about the SoundFont itself",
    describeSoundFont(source, name),
  )
  const author = await askForText(
    "author",
    "Who made it?",
    firstOf("IENG")?.slice(0, 100).trim(),
  )
  const license = given.license ?? (await askForLicense())
  const copyright = await askForText(
    "copyright",
    "Its copyright notice",
    firstOf("ICOP")?.slice(0, 200).trim() ??
      `Copyright ${new Date().getFullYear()} ${author}`,
  )
  const edition =
    given.edition ??
    (
      await ask(
        prompts.text({
          message: 'Its version, such as "v3.4 Final" (optional)',
          validate: (value) =>
            value?.trim()
              ? fontInfoSchema.shape.edition.safeParse(value.trim()).error
                  ?.issues[0]?.message
              : undefined,
        }),
      )
    )?.trim()
  return {
    id,
    ...(edition ? { edition } : {}),
    name,
    description,
    author,
    license,
    copyright,
  }
}

async function askForLicense(): Promise<FontInfo["license"]> {
  const common = Object.keys(licenseHints).slice(0, 3) as FontInfo["license"][]
  const license = await ask(
    prompts.select<FontInfo["license"] | "other">({
      message: "Which license does it have?",
      maxItems: 10,
      options: [
        ...[...new Set([...common, ...acceptedLicenses])].map((value) => {
          const hint = licenseHints[value]
          return {
            value,
            label: value,
            ...(hint === undefined ? {} : { hint }),
          }
        }),
        { value: "other", label: "Another one, or I do not know" },
      ],
    }),
  )
  if (license === "other") {
    throw new CancelledError(
      "The registry only takes SoundFonts that everybody may change and share. To use yours without the registry, run: pnpm sf1 split <file.sf2> --out <directory>",
    )
  }
  return license
}
