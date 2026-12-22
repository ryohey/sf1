import { expect, test } from "vitest"
import {
  formatMidiText,
  formatReference,
  parseMidiText,
  parseReference,
  toTitle,
} from "../src/reference.ts"
import vectors from "./reference-vectors.json" with { type: "json" }

const { references, midiTexts } = vectors
const sha256 = "0".repeat(64)

test.each(references.valid)("reads: $name", ({ text, value, readOnly }) => {
  expect(parseReference(text)).toEqual(value)
  if (readOnly) {
    // Nobody could look for it, so programs must not write it
    expect(() => formatReference(value)).toThrow("needs a title")
    return
  }
  // What it writes may be shorter, but means the same
  const written = formatReference(value)
  expect(written).toMatch(/^[\x21-\x7e]+$/)
  expect(parseReference(written)).toEqual(value)
})

test.each(references.invalid)("refuses: $name", ({ text }) => {
  expect(parseReference(text)).toBeNull()
})

test.each(midiTexts.valid)("reads text event: $name", ({ text, channel }) => {
  const value = parseMidiText(text)
  expect(value?.channel).toBe(channel)
  expect(value && formatMidiText(value)).toBe(text)
})

test.each(midiTexts.invalid)("refuses text event: $name", ({ text }) => {
  expect(parseMidiText(text)).toBeNull()
})

test("writes titles of any text, and nothing else that is not allowed", () => {
  for (const title of [
    "a&sha256=1",
    "100%",
    "' * (x)!",
    "\ud800",
    "é".repeat(300),
  ]) {
    const text = formatReference({ sha256, title: toTitle(title) ?? "?" })
    expect(parseReference(text)?.sha256).toBe(sha256)
  }
  expect(() => formatReference({ sha256: "x", title: "A" })).toThrow()
  expect(() =>
    formatReference({
      sha256,
      registry: { owner: "a", font: "b?c", instrument: "d" },
    }),
  ).toThrow()
})
