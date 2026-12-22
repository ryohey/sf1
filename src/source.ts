import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { FontDefinition } from "./definition.ts"
import { sha256 } from "./hash.ts"

export const maxSourceSize = 1024 * 1024 * 1024

/** Downloads the SoundFont of a definition, or reads it from the cache. */
export async function fetchSource(
  { source }: Pick<FontDefinition, "source">,
  cacheDir: string,
): Promise<Uint8Array> {
  const cachePath = join(cacheDir, `${source.sha256}.sf2`)
  const cached = await readFile(cachePath).catch(() => null)
  if (cached !== null && sha256(cached) === source.sha256) {
    return cached
  }

  const response = await fetch(source.url)
  if (!response.ok || response.body === null) {
    throw new Error(`${source.url} answered ${response.status}`)
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > maxSourceSize) {
      throw new Error(`${source.url} is larger than ${maxSourceSize} bytes`)
    }
    chunks.push(chunk)
  }
  const data = Buffer.concat(chunks)
  const actual = sha256(data)
  if (actual !== source.sha256) {
    throw new Error(
      `${source.url} has sha256 ${actual}, but font.yaml says ${source.sha256}`,
    )
  }
  await mkdir(cacheDir, { recursive: true })
  await writeFile(cachePath, data)
  return data
}
