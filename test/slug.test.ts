import { expect, test } from "vitest"
import { assignSlugs, type Patch } from "../src/slug.ts"

const patch = (name: string, program = 0, isDrum = false): Patch => ({
  name,
  bank: 0,
  program,
  isDrum,
})

test("turns names into readable ids", () => {
  expect(
    assignSlugs([
      patch("Yamaha Grand Piano"),
      patch("  Fingered Bs. "),
      patch("Café & Synth+"),
    ]),
  ).toEqual(["yamaha-grand-piano", "fingered-bs", "cafe-and-synth-plus"])
})

test("adds the patch to every preset that shares a name, whatever the order", () => {
  const presets = [
    patch("Piano", 0),
    patch("piano", 1),
    patch("Piano", 0, true),
  ]
  const ids = ["piano-0-0", "piano-0-1", "piano-drum-0-0"]
  expect(assignSlugs(presets)).toEqual(ids)
  expect(assignSlugs(presets.toReversed())).toEqual(ids.toReversed())
})

test("names without usable characters get the patch as id", () => {
  expect(assignSlugs([patch("ピアノ", 3)])).toEqual(["preset-0-3"])
})

test("rejects presets that cannot be told apart", () => {
  expect(() => assignSlugs([patch("Piano"), patch("Piano")])).toThrow(
    "piano-0-0",
  )
})
