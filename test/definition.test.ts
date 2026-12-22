import { expect, test } from "vitest"
import {
  listFontIds,
  loadDefinition,
  parseDefinition,
} from "../src/definition.ts"

const yaml = (overrides: Record<string, string> = {}) => {
  const fields = {
    name: "Test",
    version: "1.0.0",
    description: "A test",
    author: "Someone",
    license: "MIT",
    copyright: "Copyright Someone",
    source: `{ url: "https://example.com/a.sf2", sha256: "${"0".repeat(64)}" }`,
    ...overrides,
  }
  return Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n")
}

test("reads a definition", () => {
  expect(parseDefinition("test", yaml(), "text")).toMatchObject({
    id: "test",
    license: "MIT",
    licenseText: "text",
  })
})

test.each([
  ["a license that is not accepted", { license: "CC-BY-NC-4.0" }],
  ["a version range", { version: "^1.0.0" }],
  ["an unknown field", { extra: "1" }],
  [
    "a source without https",
    {
      source: `{ url: "http://a.example/a.sf2", sha256: "${"0".repeat(64)}" }`,
    },
  ],
])("rejects %s", (_, overrides) => {
  expect(() => parseDefinition("test", yaml(overrides), "")).toThrow()
})

test.each(["index", "Upper", "../x"])("rejects the id %s", (id) => {
  expect(() => parseDefinition(id, yaml(), "")).toThrow(id)
})

test("every definition in fonts/ is valid", async () => {
  for (const id of await listFontIds("fonts")) {
    await loadDefinition("fonts", id)
  }
})
