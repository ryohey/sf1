/**
 * References to instruments, as songs store them. docs/reference.md is the
 * specification. This file has no imports, so that others can copy it.
 */
export interface InstrumentReference {
  /** Of the SoundFont file with the instrument. The only thing that counts. */
  sha256: string
  /** Where the registry has it. Only helps to find the file. */
  registry?: {
    owner: string
    font: string
    version: string
    instrument: string
  }
  /**
   * What to call the instrument if there is no file to ask. Not verified, but
   * safe to show on one line.
   */
  title?: string
}

const maxLength = 1024
const maxTitleLength = 100

const slug = "[a-z0-9]+(?:-[a-z0-9]+)*"
const number = "(?:0|[1-9][0-9]{0,5})"
const pathPattern = new RegExp(
  `^(${slug})/(${slug})@(${number}\\.${number}\\.${number})/(${slug})$`,
)
const parameterPattern =
  /^([a-z][a-z0-9-]*)=((?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+)$/

/**
 * Reads a reference, or returns null for anything that is not exactly one.
 * Nothing is trimmed, lower-cased or repaired: programs that repair input in
 * different ways end up with different instruments.
 */
export function parseReference(text: string): InstrumentReference | null {
  if (text.length > maxLength || !text.startsWith("sf1:")) {
    return null
  }
  const separator = text.indexOf("?")
  if (separator < 0) {
    return null
  }
  const path = text.slice("sf1:".length, separator)
  const parameters = parseParameters(text.slice(separator + 1))
  const sha256 = parameters?.get("sha256")
  if (
    parameters === null ||
    sha256 === undefined ||
    !/^[0-9a-f]{64}$/.test(sha256)
  ) {
    return null
  }
  const reference: InstrumentReference = { sha256 }

  if (path !== "") {
    const match = pathPattern.exec(path)
    if (match === null) {
      return null
    }
    const [, owner, font, version, instrument] = match as unknown as [
      string,
      string,
      string,
      string,
      string,
    ]
    if (owner.length > 39 || font.length > 50) {
      return null
    }
    reference.registry = { owner, font, version, instrument }
  }

  // Never a reason to refuse: what is printable depends on the Unicode version
  const title = toTitle(parameters.get("title") ?? "")
  if (title !== undefined) {
    reference.title = title
  }
  return reference
}

export function formatReference(reference: InstrumentReference): string {
  const { sha256, registry } = reference
  const title = toTitle(reference.title ?? "")
  const path =
    registry === undefined
      ? ""
      : `${registry.owner}/${registry.font}@${registry.version}/${registry.instrument}`
  const query =
    title === undefined
      ? `sha256=${sha256}`
      : `sha256=${sha256}&title=${encode(title)}`
  const text = `sf1:${path}?${query}`
  if (parseReference(text) === null) {
    throw new Error("The reference has a value that is not allowed")
  }
  return text
}

/**
 * Makes text safe to show: one line, no control characters, and none that are
 * invisible or change the direction of the text around them.
 */
export function toTitle(text: string): string | undefined {
  const line = text.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Z}]+/gu, " ").trim()
  const title = [...line].slice(0, maxTitleLength).join("").trim()
  return title === "" ? undefined : title
}

function parseParameters(query: string): Map<string, string> | null {
  const parameters = new Map<string, string>()
  for (const item of query.split("&")) {
    const match = parameterPattern.exec(item)
    if (match === null) {
      return null
    }
    const [, key, value] = match as unknown as [string, string, string]
    // Programs disagree about which of two values counts
    if (parameters.has(key)) {
      return null
    }
    try {
      parameters.set(key, decodeURIComponent(value))
    } catch {
      return null
    }
  }
  return parameters
}

const encode = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )

/** A reference in a text event of a MIDI file, for one MIDI channel */
export interface MidiReference {
  reference: InstrumentReference
  /** From 1 to 16 */
  channel: number
}

export function parseMidiText(text: string): MidiReference | null {
  const match = /^(\S+) channel=([1-9]|1[0-6])$/.exec(text)
  if (match === null) {
    return null
  }
  const reference = parseReference(match[1] as string)
  return reference === null ? null : { reference, channel: Number(match[2]) }
}

export function formatMidiText({ reference, channel }: MidiReference): string {
  const text = `${formatReference(reference)} channel=${channel}`
  if (parseMidiText(text) === null) {
    throw new Error("The channel has to be from 1 to 16")
  }
  return text
}
