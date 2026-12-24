import { sha256 } from "../hash.ts"
import { type HashIndexEntry, indexPackageName } from "../package.ts"
import type { FontRecord } from "../records.ts"

interface Options {
  /** Version or tag of the index */
  indexVersion: string
  fetch: (url: string) => Promise<Response>
  /** Waits before another attempt */
  wait: () => Promise<void>
}

const maxAttempts = 10
const parallelDownloads = 8

/**
 * Finds every instrument by its hash in the index and downloads it, as a
 * program does that opens a song. Returns what went wrong.
 */
export async function checkDelivery(
  mirror: string,
  records: readonly FontRecord[],
  { indexVersion, fetch, wait }: Options,
): Promise<string[]> {
  const download = async (path: string) => {
    for (let attempt = 1; ; attempt++) {
      const problem = await fetch(mirror + path).then(
        async (response) => {
          if (!response.ok) {
            return `status ${response.status}`
          }
          // Without it, browsers do not let other websites read the file
          if (response.headers.get("access-control-allow-origin") !== "*") {
            return "no access from other websites"
          }
          return new Uint8Array(await response.arrayBuffer())
        },
        (e: Error) => e.message,
      )
      if (typeof problem !== "string") {
        return problem
      }
      // A new version takes a while to arrive
      if (attempt === maxAttempts) {
        throw new Error(`${mirror}${path}: ${problem}`)
      }
      await wait()
    }
  }

  const parts = new Map<string, Promise<Record<string, HashIndexEntry>>>()
  const loadPart = (prefix: string) => {
    const part =
      parts.get(prefix) ??
      download(
        `${indexPackageName}@${indexVersion}/hashes/${prefix}.json`,
      ).then((data) => JSON.parse(new TextDecoder().decode(data)))
    parts.set(prefix, part)
    return part
  }

  const problems: string[] = []
  const queue = records.flatMap((r) =>
    r.instruments.map(({ id, sha256 }) => ({ name: `${r.id}/${id}`, sha256 })),
  )
  const work = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        const file = (await loadPart(item.sha256.slice(0, 2)))[item.sha256]
          ?.file
        if (file === undefined) {
          problems.push(`${mirror}: ${item.name} is not in the index`)
        } else if (sha256(await download(file)) !== item.sha256) {
          problems.push(`${mirror}${file}: other content than was accepted`)
        }
      } catch (e) {
        problems.push(`${item.name}: ${(e as Error).message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: parallelDownloads }, work))
  return problems
}
