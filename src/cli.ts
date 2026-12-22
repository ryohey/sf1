import { appendFile, mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  type FontDefinition,
  listFontIds,
  loadDefinition,
} from "./definition.ts"
import {
  createFontIndex,
  indexPackageName,
  isIndexPublished,
  writeIndexPackage,
} from "./font-index.ts"
import { type FontManifest, packageScope } from "./manifest.ts"
import { writeFontPackage } from "./package.ts"
import { type FontStatus, fetchPublished, getFontStatus } from "./registry.ts"
import { fetchSource } from "./source.ts"
import { splitSoundFont } from "./split.ts"

const usage = `Usage:
  sf1 build <id>...                    Build the packages of these SoundFonts
  sf1 build --unpublished              Build every version that is not on npm
      --index-version <version>        Also build the index package if it changed

Packages are written to dist/<id>.`

const root = resolve(import.meta.dirname, "..")
const fontsDir = join(root, "fonts")
const distDir = join(root, "dist")
const cacheDir = join(root, ".cache")

async function build(definition: FontDefinition) {
  const source = await fetchSource(definition, cacheDir)
  const instruments = await splitSoundFont(source)
  const manifest = await writeFontPackage(
    definition,
    instruments,
    join(distDir, definition.id),
  )
  await report(createSummary(manifest))
}

async function buildUnpublished(indexVersion: string | undefined) {
  const ids = await listFontIds(fontsDir)
  const definitions = await Promise.all(
    ids.map((id) => loadDefinition(fontsDir, id)),
  )
  const statuses = new Map<FontDefinition, FontStatus>()
  for (const definition of definitions) {
    const published = await fetchPublished(`${packageScope}/${definition.id}`)
    statuses.set(definition, getFontStatus(definition, published))
  }
  const withStatus = (status: FontStatus) =>
    definitions.filter((d) => statuses.get(d) === status)

  const publish = withStatus("new-version")
  const bootstrap = withStatus("new-package")
  for (const definition of [...publish, ...bootstrap]) {
    await build(definition)
  }
  const publishDirs = publish.map((d) => d.id)
  const bootstrapDirs = bootstrap.map((d) => d.id)

  if (indexVersion !== undefined) {
    // A package that CI cannot publish yet must not be listed
    const index = createFontIndex(
      definitions.filter((d) => statuses.get(d) !== "new-package"),
    )
    const published = await fetchPublished(indexPackageName)
    if (index.fonts.length > 0 && !isIndexPublished(index, published)) {
      await writeIndexPackage(index, indexVersion, join(distDir, "index"))
      const dirs = published === null ? bootstrapDirs : publishDirs
      dirs.push("index")
    }
  }

  await mkdir(distDir, { recursive: true })
  await writeFile(join(distDir, "publish.txt"), toLines(publishDirs))
  if (bootstrapDirs.length > 0) {
    const names = bootstrapDirs.map((dir) => `\`${packageScope}/${dir}\``)
    await report(
      `New on npm, so a maintainer has to publish the first version (see docs/publishing.md): ${names.join(", ")}`,
    )
  }
}

const toLines = (items: readonly string[]) =>
  items.map((item) => `${item}\n`).join("")

function createSummary(manifest: FontManifest) {
  const total = manifest.instruments.reduce((sum, i) => sum + i.size, 0)
  const rows = manifest.instruments.map(
    (i) =>
      `| ${i.id} | ${escapeCell(i.name)} | ${i.isDrum ? "drums" : i.bank} | ${i.program} | ${formatSize(i.size)} |`,
  )
  return [
    `### ${packageScope}/${manifest.id}@${manifest.version}`,
    "",
    `${escapeCell(manifest.name)} by ${escapeCell(manifest.author)}, ${manifest.license}. ${rows.length} instruments, ${formatSize(total)}.`,
    "",
    "<details><summary>Instruments</summary>",
    "",
    "| Id | Name | Bank | Program | Size |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "</details>",
  ].join("\n")
}

// Names come from the submitted file
const escapeCell = (text: string) => text.replace(/[|<>&`[\]\\\n\r]/g, " ")

const formatSize = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`

/** Prints, and adds to the summary page of the GitHub Actions run. */
async function report(markdown: string) {
  console.log(markdown)
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    await appendFile(summaryPath, `${markdown}\n\n`)
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      unpublished: { type: "boolean", default: false },
      "index-version": { type: "string" },
    },
  })
  const [command, ...ids] = positionals
  if (command !== "build" || values.unpublished === ids.length > 0) {
    throw new Error(usage)
  }
  if (values.unpublished) {
    await buildUnpublished(values["index-version"])
    return
  }
  for (const id of ids) {
    await build(await loadDefinition(fontsDir, id))
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
