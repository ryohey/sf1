import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { FontDefinition } from "./definition.ts"
import { sha256 } from "./hash.ts"
import { packageScope } from "./manifest.ts"
import { repositoryUrl } from "./package.ts"
import type { PublishedPackage } from "./registry.ts"

export const indexPackageName = `${packageScope}/index`

export interface FontIndex {
  formatVersion: 1
  fonts: {
    id: string
    /** npm package that holds the font */
    package: string
    version: string
    name: string
    description: string
    author: string
    license: string
  }[]
}

export function createFontIndex(
  definitions: readonly FontDefinition[],
): FontIndex {
  return {
    formatVersion: 1,
    fonts: definitions.map((d) => ({
      id: d.id,
      package: `${packageScope}/${d.id}`,
      version: d.version,
      name: d.name,
      description: d.description,
      author: d.author,
      license: d.license,
    })),
  }
}

const contentHash = (index: FontIndex) =>
  sha256(Buffer.from(JSON.stringify(index)))

export function isIndexPublished(
  index: FontIndex,
  published: PublishedPackage | null,
): boolean {
  const latest = published?.versions[published["dist-tags"].latest ?? ""]
  const info = latest?.sf1 as { contentSha256?: string } | undefined
  return info?.contentSha256 === contentHash(index)
}

export async function writeIndexPackage(
  index: FontIndex,
  version: string,
  outDir: string,
) {
  const packageJson = {
    name: indexPackageName,
    version,
    description: "List of the SoundFonts in the sf1 registry",
    keywords: ["soundfont", "sf2", "sf3", "midi"],
    license: "CC0-1.0",
    repository: { type: "git", url: repositoryUrl },
    type: "module",
    sideEffects: false,
    exports: {
      ".": "./index.js",
      "./index.json": "./index.json",
      "./package.json": "./package.json",
    },
    files: ["index.js", "index.json"],
    publishConfig: { access: "public" },
    sf1: { contentSha256: contentHash(index) },
  }
  const json = JSON.stringify(index, null, 2)
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })
  await writeFile(
    join(outDir, "package.json"),
    `${JSON.stringify(packageJson, null, 2)}\n`,
  )
  await writeFile(join(outDir, "index.json"), `${json}\n`)
  await writeFile(join(outDir, "index.js"), `export default ${json}\n`)
  await writeFile(
    join(outDir, "README.md"),
    `# ${indexPackageName}\n\nThe SoundFonts in the [sf1](https://github.com/ryohey/sf1) registry: \`index.json\`.\n`,
  )
}
