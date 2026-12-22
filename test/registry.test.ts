import { expect, test } from "vitest"
import { createFontIndex, isIndexPublished } from "../src/font-index.ts"
import { getFontStatus, type PublishedPackage } from "../src/registry.ts"

const definition = {
  id: "test",
  version: "1.0.0",
  source: { url: "https://example.com/a.sf2", sha256: "aaa" },
}
const published = (
  version: string,
  sourceSha256: string,
): PublishedPackage => ({
  "dist-tags": { latest: version },
  versions: { [version]: { sf1: { sourceSha256, splitterVersion: 1 } } },
})

test("tells what has to be published", () => {
  expect(getFontStatus(definition, null)).toBe("new-package")
  expect(getFontStatus(definition, published("0.9.0", "aaa"))).toBe(
    "new-version",
  )
  expect(getFontStatus(definition, published("1.0.0", "aaa"))).toBe("published")
})

test("rejects another SoundFont under a published version", () => {
  expect(() => getFontStatus(definition, published("1.0.0", "bbb"))).toThrow(
    "Raise the version",
  )
})

test("an index that npm does not have is not published", () => {
  expect(isIndexPublished(createFontIndex([]), null)).toBe(false)
  expect(isIndexPublished(createFontIndex([]), published("1.0.0", "a"))).toBe(
    false,
  )
})
