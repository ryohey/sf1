import {
  type BasicPreset,
  BasicSoundBank,
  SoundBankLoader,
} from "spessasynth_core"
import { beforeAll, describe, expect, test } from "vitest"
import {
  packageVersionOf,
  prepareSubmission,
  verifySubmission,
} from "../src/accept.ts"
import { checkArchive } from "../src/ci/archive.ts"
import { commentOnRejected } from "../src/ci/comments.ts"
import { checkDelivery } from "../src/ci/delivery.ts"
import { describeSoundFont } from "../src/describe.ts"
import type { FontInfo } from "../src/font.ts"
import { limits } from "../src/font.ts"
import { sha256 } from "../src/hash.ts"
import { loadTransfers, type NameTransfers } from "../src/names.ts"
import {
  createFontIndex,
  createHashIndex,
  createIndexPackage,
  escapeMarkdown,
} from "../src/package.ts"
import { loadRecommended, parseRecommended } from "../src/recommended.ts"
import {
  type FontRecord,
  formatRecord,
  loadRecords,
  samplesOf,
  sourceName,
} from "../src/records.ts"
import {
  NeedsReviewError,
  RejectedError,
  type Submitter,
} from "../src/review.ts"
import { createSourceParts } from "../src/submission.ts"
import { createTestBank } from "./test-bank.ts"

const info: FontInfo = {
  id: "test",
  name: "Test",
  description: "A test",
  author: "Someone",
  license: "MIT",
  copyright: "Copyright Someone",
}
const alice = { login: "Alice", id: 1 }
const bob = { login: "bob", id: 2 }

let source: Uint8Array
let accepted: FontRecord

/** Later submissions come at a later time */
const context = (submitter: Submitter, records: FontRecord[] = []) => ({
  submitter,
  commit: "a".repeat(40),
  acceptedAt: `2026-01-01T09:30:0${records.length}.000Z`,
  isReviewed: false,
  registry: {
    records,
    transfers: {} as NameTransfers,
    now: new Date("2026-01-01T10:00:00Z"),
  },
})

const accept = (
  font: Partial<FontInfo>,
  data: Uint8Array,
  { registry, ...submission }: ReturnType<typeof context>,
) => prepareSubmission({ ...info, ...font }, data, submission, registry)

type Bank = ReturnType<typeof SoundBankLoader.fromArrayBuffer>

function edit(data: Uint8Array, change: (bank: Bank) => void) {
  const bank = SoundBankLoader.fromArrayBuffer(
    data.slice().buffer as ArrayBuffer,
  )
  change(bank)
  return new Uint8Array(bank.writeSF2())
}

const noise = (length: number) => {
  let seed = 1
  return Float32Array.from({ length }, () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647 - 0.5
  })
}

/** The same SoundFont with one more instrument */
const fork = () =>
  edit(source, (bank) => {
    const other = SoundBankLoader.fromArrayBuffer(
      BasicSoundBank.getSampleSoundBankFile(),
    )
    other.samples[0]?.setAudioData(noise(5000), 44100)
    for (const item of [...other.samples, ...other.instruments]) {
      item.name = "Noise"
    }
    const preset = bank.clonePreset(other.presets[0] as BasicPreset)
    preset.name = "Noise"
    preset.program = 90
  })

beforeAll(async () => {
  await BasicSoundBank.ready
  source = await createTestBank()
  accepted = (await accept({}, source, context(alice))).record
})

test("accepts a submission and records what is in it", () => {
  expect(accepted).toMatchObject({
    owner: "alice",
    ownerId: 1,
    packageVersion: "1.20260101.93000",
  })
  expect(accepted.instruments).toHaveLength(3)
  expect(samplesOf(accepted).size).toBe(1)
})

describe("copies and forks", () => {
  test("a copy with other names and credits is rejected", async () => {
    const copy = edit(source, (bank) => {
      bank.soundBankInfo.name = "Mine"
      for (const preset of bank.presets) {
        preset.name = `My ${preset.name}`
        preset.program += 20
      }
      for (const sample of bank.samples) {
        sample.name = "x"
      }
    })
    expect(copy).not.toEqual(source)
    await expect(
      accept({ id: "mine" }, copy, context(bob, [accepted])),
    ).rejects.toThrow("already in test@")
  })

  test("a fork is accepted and names the original", async () => {
    const { record, related } = await accept(
      { id: "fork" },
      fork(),
      context(bob, [accepted]),
    )
    expect(record.owner).toBe("bob")
    expect(related).toEqual([{ font: "test", sharedSamples: 0.5 }])
  })

  test("a fork with another license waits for a person", async () => {
    const ctx = context(bob, [accepted])
    await expect(
      accept({ id: "fork", license: "CC0-1.0" }, fork(), ctx),
    ).rejects.toThrow(NeedsReviewError)
    await accept({ id: "fork", license: "CC0-1.0" }, fork(), {
      ...ctx,
      isReviewed: true,
    })
  })

  test("the owner can submit another file under the same name", async () => {
    const ctx = context(alice, [accepted])
    await accept({ edition: "v9 (remix)" }, fork(), ctx)
    await expect(accept({}, source, ctx)).rejects.toThrow("already")
  })
})

describe("ownership", () => {
  test("a name belongs to whoever is first", async () => {
    await expect(accept({}, fork(), context(bob, [accepted]))).rejects.toThrow(
      'the name "test" is taken by alice',
    )
  })

  test("maintainers can give a name to someone else", async () => {
    const transfers = { test: { owner: "bob", ownerId: 2 } }
    const contextOf = (submitter: Submitter) => {
      const ctx = context(submitter, [accepted])
      return { ...ctx, registry: { ...ctx.registry, transfers } }
    }
    const { record } = await accept({}, fork(), contextOf(bob))
    await expect(accept({}, fork(), contextOf(alice))).rejects.toThrow(
      "taken by bob",
    )
    // The file of the previous holder stays, so songs do not change
    const index = createFontIndex([accepted, record], [], transfers)
    expect(index.fonts).toMatchObject([
      { owner: "bob", files: [{ owner: "alice" }, { owner: "bob" }] },
    ])
  })

  test("a name is free again when its files were removed", async () => {
    const removed = { ...accepted, removed: "Not a SoundFont of that name" }
    const { record } = await accept({}, fork(), context(bob, [removed]))
    expect(createFontIndex([removed, record], [], {}).fonts).toMatchObject([
      { owner: "bob", files: [{ owner: "bob" }] },
    ])
  })

  test("a login that changed hands does not get the name", async () => {
    await expect(
      accept({}, fork(), context({ ...alice, id: 9 }, [accepted])),
    ).rejects.toThrow("is taken")
  })
})

describe("malicious input", () => {
  /** What the registry does with a pull request */
  const verify = async (
    change: (record: Record<string, unknown>) => unknown,
    parts = createSourceParts(source),
    submitter = alice,
  ) => {
    const { registry } = context(alice)
    const record = change(JSON.parse(formatRecord(accepted)))
    return verifySubmission(
      Buffer.from(
        typeof record === "string"
          ? record
          : `${JSON.stringify(record, null, 2)}\n`,
      ),
      parts,
      { submitter, isReviewed: false },
      registry,
    )
  }

  test("an honest record is accepted as it is", async () => {
    const { record, packageFiles } = await verify((r) => r)
    expect(record).toEqual(accepted)
    expect(packageFiles.size).toBeGreaterThan(accepted.instruments.length * 2)
  })

  test.each<[string, object]>([
    ["path in the id", { id: "../../x" }],
    ["unknown fields", { scripts: { install: "x" } }],
    ["direction characters", { name: "a\u202eb" }],
    ["line breaks", { copyright: "a\nb" }],
    ["a license that is not on the list", { license: "Proprietary" }],
    ["line breaks in the edition", { edition: "1\n2" }],
    ["another hash", { sourceSha256: "0".repeat(64) }],
    ["another package", { package: "left-pad" }],
    ["another version", { packageVersion: "1.20260101.93001" }],
    ["a pull request", { pullRequest: 1 }],
    ["similar SoundFonts", { related: [] }],
    ["removal", { removed: "x" }],
    ["an old splitter", { splitterVersion: 1 }],
    ["another account", { ownerId: 2 }],
    ["another owner", { owner: "bob" }],
    ["no instruments", { instruments: [] }],
    ["the future", { acceptedAt: "2026-01-01T11:00:00.000Z" }],
    ["the past", { acceptedAt: "2025-11-01T11:00:00.000Z" }],
    ["another form of the time", { acceptedAt: "2026-01-01T09:30:00Z" }],
  ])("record: %s", async (_, change) => {
    await expect(verify((r) => ({ ...r, ...change }))).rejects.toThrow(
      RejectedError,
    )
  })

  test.each([
    "sha256",
    "sound",
    "name",
    "id",
    "samples",
  ])("an instrument with another %s is found", async (field) => {
    const change = (record: Record<string, unknown>) => {
      const [first, ...rest] = record.instruments as FontRecord["instruments"]
      const value =
        field === "samples"
          ? ["f".repeat(32)]
          : "f".repeat(field === "sound" ? 32 : 64)
      return { ...record, instruments: [{ ...first, [field]: value }, ...rest] }
    }
    await expect(verify(change)).rejects.toThrow("splitting the SoundFont")
  })

  test("the record has one form", async () => {
    for (const text of [
      JSON.stringify(accepted),
      `${formatRecord(accepted)}\n`,
      formatRecord(accepted).replace("{", '{"id": "x",'),
    ]) {
      await expect(verify(() => text)).rejects.toThrow("command line tool")
    }
    for (const text of ["", "[]", "null", "{"]) {
      await expect(verify(() => text)).rejects.toThrow("the record")
    }
    await expect(
      verify(() => " ".repeat(limits.recordBytes + 1)),
    ).rejects.toThrow("too large")
  })

  test("nobody can submit for someone else", async () => {
    await expect(verify((r) => r, undefined, bob)).rejects.toThrow(
      'the pull request is from "bob"',
    )
  })

  test("extra, missing and other source files", async () => {
    const parts = () => createSourceParts(source)
    await expect(
      verify((r) => r, parts().set("a.js", Buffer.from("x"))),
    ).rejects.toThrow("not parts")
    await expect(verify((r) => r, new Map())).rejects.toThrow("missing")
    await expect(verify((r) => r, createSourceParts(fork()))).rejects.toThrow(
      "does not match",
    )
  })

  test("other file types", async () => {
    for (const data of [Buffer.from("<html>"), Buffer.from("RIFF    WAVE")]) {
      await expect(accept({}, data, context(alice))).rejects.toThrow(
        "not a SoundFont",
      )
    }
  })

  test("damaged SoundFonts are rejected or split into valid files", async () => {
    // Also keeps ids safe as file names, whatever the names in the file are
    let seed = 42
    const random = (max: number) => {
      seed = (seed * 16807) % 2147483647
      return seed % max
    }
    const pdta = Buffer.from(source).indexOf("pdta")
    let rejected = 0
    for (let i = 0; i < 60; i++) {
      const data = source.slice()
      for (let n = 0; n < 4; n++) {
        data[pdta + random(data.length - pdta)] = random(256)
      }
      try {
        const { record, packageFiles } = await accept({}, data, context(alice))
        for (const { id } of record.instruments) {
          expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        }
        for (const path of packageFiles.keys()) {
          expect(path).not.toContain("..")
        }
      } catch (e) {
        expect((e as Error).constructor.name).toBe("RejectedError")
        rejected++
      }
    }
    expect(rejected).toBeGreaterThan(0)
  }, 120_000)

  test("hidden data in the SoundFont does not reach the package", async () => {
    const secret = "HIDDEN-PAYLOAD"
    const hidden = edit(source, (bank) => {
      bank.soundBankInfo.comment = secret
      bank.soundBankInfo.software = secret
    })
    const data = Buffer.concat([hidden, Buffer.from(secret)])
    const { packageFiles } = await accept({}, data, context(alice))
    for (const content of packageFiles.values()) {
      expect(Buffer.from(content as string).includes(secret)).toBe(false)
    }
  })

  test("text cannot leave its place in comments and READMEs", () => {
    const comment = commentOnRejected("```\n@everyone <img> `x`")
    expect(comment.match(/```/g)).toHaveLength(2)
    expect(escapeMarkdown("[a](https://x) <b>")).not.toMatch(/[[\]()<>]/)
  })
})

test("the files do not depend on what the submitter says", async () => {
  const { record } = await accept(
    { author: "Bob", copyright: "Copyright Bob", license: "CC0-1.0" },
    source,
    context(bob),
  )
  expect(record.instruments).toEqual(accepted.instruments)
})

describe("time", () => {
  test("a version has no leading zeros", () => {
    expect(packageVersionOf("2026-12-05T00:07:09.000Z")).toBe("1.20261205.709")
  })

  test("two SoundFonts cannot have the same version", async () => {
    const ctx = { ...context(bob, [accepted]), acceptedAt: accepted.acceptedAt }
    await expect(accept({ id: "fork" }, fork(), ctx)).rejects.toThrow(
      "in the same second",
    )
  })

  test("a file cannot be older than the others under its name", async () => {
    const ctx = {
      ...context(alice, [accepted]),
      acceptedAt: "2026-01-01T09:29:00.000Z",
    }
    await expect(accept({}, fork(), ctx)).rejects.toThrow("Check your clock")
  })
})

describe("index", () => {
  test("only accepted files can be recommended", () => {
    const name = sourceName(accepted)
    const recommended = parseRecommended(JSON.stringify([name]), [accepted])
    expect(createFontIndex([accepted], recommended, {})).toMatchObject({
      fonts: [
        {
          owner: "alice",
          id: "test",
          files: [
            {
              sourceSha256: accepted.sourceSha256,
              isRecommended: true,
              packageVersion: "1.20260101.93000",
            },
          ],
        },
      ],
    })
    for (const other of ["test", name.replace("test", "other")]) {
      expect(() =>
        parseRecommended(JSON.stringify([other]), [accepted]),
      ).toThrow("not in the registry")
    }
  })

  test("a hash leads to the file in the package", async () => {
    const { packageFiles } = await accept({}, source, context(alice))
    const hashes = createHashIndex([accepted])
    expect(hashes.size).toBe(256)
    for (const { sha256: hash } of accepted.instruments) {
      const path = hashes.get(hash.slice(0, 2))?.[hash]?.file ?? ""
      const prefix = "@sf1/soundfonts@1.20260101.93000/"
      expect(path.startsWith(prefix)).toBe(true)
      const data = packageFiles.get(path.slice(prefix.length)) as Uint8Array
      expect(sha256(data)).toBe(hash)
    }
  })

  test("the addresses in registry.json lead to the files", () => {
    const files = createIndexPackage(
      createFontIndex([accepted], [], {}),
      createHashIndex([accepted]),
      "1.0.0",
    )
    const { files: bases } = JSON.parse(files.get("registry.json") ?? "")
    const hash = accepted.instruments[0]?.sha256 ?? ""
    const { file } = JSON.parse(
      files.get(`hashes/${hash.slice(0, 2)}.json`) ?? "",
    )[hash]
    expect(bases.length).toBeGreaterThan(1)
    for (const base of bases) {
      expect(new URL(file, base).href).toBe(base + file)
      expect(base).toMatch(/^https:.*\/$/)
    }
  })

  describe("delivery", () => {
    const mirror = "https://mirror.test/npm/"
    /** Serves the packages like a mirror of npm */
    const serve = async (
      change: (path: string, response: Response) => Response = (_, r) => r,
    ) => {
      const { packageFiles } = await accept({}, source, context(alice))
      const index = createIndexPackage(
        createFontIndex([accepted], [], {}),
        createHashIndex([accepted]),
        "1.2.1",
      )
      let waits = 0
      const problems = await checkDelivery(mirror, [accepted], {
        indexVersion: "1.2.1",
        fetch: async (url) => {
          const path = url.replace(mirror, "")
          const data =
            index.get(path.replace("@sf1/index@1.2.1/", "")) ??
            packageFiles.get(
              path.replace("@sf1/soundfonts@1.20260101.93000/", ""),
            )
          const headers = { "access-control-allow-origin": "*" }
          return change(
            path,
            data === undefined
              ? new Response(null, { status: 404, headers })
              : new Response(data as BodyInit, { headers }),
          )
        },
        wait: async () => {
          waits++
        },
      })
      return { problems, waits }
    }

    test("finds and downloads every instrument", async () => {
      expect(await serve()).toEqual({ problems: [], waits: 0 })
    })

    test("waits for a version that has not arrived", async () => {
      let isFirst = true
      const { problems, waits } = await serve((_, response) => {
        const result = isFirst ? new Response(null, { status: 404 }) : response
        isFirst = false
        return result
      })
      expect(problems).toEqual([])
      expect(waits).toBe(1)
    })

    test.each([
      [
        "other content",
        () =>
          new Response("x", {
            headers: { "access-control-allow-origin": "*" },
          }),
      ],
      ["status 404", () => new Response(null, { status: 404 })],
      ["no access from other websites", () => new Response("x")],
    ])("reports %s", async (message, respond) => {
      const { problems } = await serve((path, response) =>
        path.startsWith("@sf1/soundfonts") ? respond() : response,
      )
      expect(problems).toHaveLength(accepted.instruments.length)
      expect(problems[0]).toContain(message)
    })
  })

  test("removed versions are not listed, but still known", async () => {
    const removed = { ...accepted, removed: "Copyright" }
    expect(createFontIndex([removed], [], {}).fonts).toEqual([])
    await expect(accept({}, source, context(bob, [removed]))).rejects.toThrow(
      "already",
    )
  })
})

test("the description comes from the SoundFont", () => {
  const withInfo = (name: string, comment?: string) =>
    edit(source, (bank) => {
      Object.assign(bank.soundBankInfo, { name, comment })
    })
  const titled = withInfo("Light GM", "Second update\r\nLicense: …")
  expect(describeSoundFont(titled, "A320U")).toBe("Light GM")
  expect(describeSoundFont(titled, "Light GM")).toBe("Second update")
  expect(describeSoundFont(withInfo("Light GM"), "Light GM")).toBe("Light GM")
  expect(describeSoundFont(withInfo("A", "x".repeat(400)), "A")).toHaveLength(
    300,
  )
  expect(describeSoundFont(new Uint8Array(20), "A")).toBeUndefined()
})

test("a new splitter can publish the same SoundFont again", async () => {
  const old = { ...accepted, splitterVersion: 0 }
  const { record } = await accept({}, source, context(alice, [old]))
  expect(record.sourceSha256).toBe(old.sourceSha256)
  await expect(
    accept({}, source, context(alice, [{ ...old, removed: "Copyright" }])),
  ).rejects.toThrow("already")
})

test("a removed instrument keeps its name and leads to similar ones", () => {
  const [wanted, ...rest] = accepted.instruments
  if (wanted === undefined) {
    throw new Error("no instrument")
  }
  const removed = {
    ...accepted,
    removed: "Copyright",
    instruments: [{ ...wanted, samples: ["a", "b", "c", "d"] }],
  }
  const instrument = (
    digit: string,
    sound: string,
    samples: string[],
  ): FontRecord["instruments"][number] => ({
    ...wanted,
    sha256: digit.repeat(64),
    sound,
    samples,
  })
  const pack = {
    ...accepted,
    id: "pack",
    instruments: [
      instrument("1", "other", ["a"]),
      instrument("2", "other", ["a", "b", "c", "x"]),
      instrument("3", wanted.sound, ["a", "b", "c", "d"]),
      ...rest.map((i) => ({ ...i, sound: "other", samples: [] })),
    ],
  }
  const entry = createHashIndex([removed, pack]).get(wanted.sha256.slice(0, 2))
  expect(entry?.[wanted.sha256]).toEqual({
    name: wanted.name,
    font: "test",
    owner: "alice",
    substitutes: [
      { sha256: "3".repeat(64), sharedSamples: 1, isSameSound: true },
      { sha256: "2".repeat(64), sharedSamples: 0.75, isSameSound: false },
    ],
  })
})

test("recommended.json and the records in the repository are valid", async () => {
  await loadRecommended(".", await loadRecords("."))
  await loadTransfers(".")
})

test("an archive has to match the record", async () => {
  const { instruments } = await accept({}, source, context(alice))
  const read = (id: string) =>
    instruments.find((i) => i.id === id)?.data ?? new Uint8Array()
  checkArchive(accepted, source, read)
  expect(() => checkArchive(accepted, source.slice(1), read)).toThrow()
  expect(() => checkArchive(accepted, source, () => new Uint8Array(1))).toThrow(
    "does not match",
  )
})
