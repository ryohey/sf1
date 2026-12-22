import type { FontDefinition } from "./definition.ts"
import { packageScope } from "./manifest.ts"
import { splitterVersion } from "./split.ts"

/** What identifies a build, kept in the package.json of every font package */
export interface BuildInfo {
  sourceSha256: string
  splitterVersion: number
}

/** The part of npm's package document that the registry reads */
export interface PublishedPackage {
  "dist-tags": Record<string, string>
  versions: Record<string, { sf1?: unknown }>
}

export type FontStatus =
  /** The version is on npm */
  | "published"
  /** The package is on npm, the version is not */
  | "new-version"
  /** npm does not know the package yet, so CI cannot publish it */
  | "new-package"

export async function fetchPublished(
  name: string,
): Promise<PublishedPackage | null> {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}`
  const response = await fetch(url)
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return (await response.json()) as PublishedPackage
}

export const buildInfo = (
  definition: Pick<FontDefinition, "source">,
): BuildInfo => ({
  sourceSha256: definition.source.sha256,
  splitterVersion,
})

/**
 * Compares a definition with what npm has. Published versions never change, so
 * a definition that points at another SoundFont needs a new version.
 */
export function getFontStatus(
  definition: Pick<FontDefinition, "id" | "version" | "source">,
  published: PublishedPackage | null,
): FontStatus {
  if (published === null) {
    return "new-package"
  }
  const version = published.versions[definition.version]
  if (version === undefined) {
    return "new-version"
  }
  const info = version.sf1 as Partial<BuildInfo> | undefined
  if (info?.sourceSha256 !== definition.source.sha256) {
    throw new Error(
      `${packageScope}/${definition.id}@${definition.version} is already published from another SoundFont. Raise the version in font.yaml.`,
    )
  }
  return "published"
}
