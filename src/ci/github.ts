export interface PullRequest {
  number: number
  draft: boolean
  changed_files: number
  /** Null when the account was deleted */
  user: { login: string; id: number } | null
  /** How the user is connected to the repository, such as "MEMBER" or "NONE" */
  author_association: string
  head: { sha: string }
  labels: { name: string }[]
}

export interface TreeEntry {
  path: string
  mode: string
  type: string
  sha: string
  size?: number
}

export type GitHub = ReturnType<typeof createGitHub>

/** The few calls the registry needs, for the repository of the workflow. */
export function createGitHub(repository: string, token: string) {
  const request = async (
    path: string,
    {
      method = "GET",
      body,
      accept = "application/vnd.github+json",
    }: {
      method?: string
      body?: unknown
      accept?: string
    } = {},
  ) => {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/${path}`,
      {
        method,
        headers: {
          accept,
          authorization: `Bearer ${token}`,
          "x-github-api-version": "2022-11-28",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    )
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status}`)
    }
    return response
  }
  const getJson = async <T>(path: string) =>
    (await (await request(path)).json()) as T

  return {
    /** Open pull requests to main, oldest first */
    async listPullRequests() {
      const all: PullRequest[] = []
      for (let page = 1; ; page++) {
        const items = await getJson<PullRequest[]>(
          `pulls?state=open&base=main&sort=created&direction=asc&per_page=100&page=${page}`,
        )
        all.push(...items)
        if (items.length < 100) {
          return all
        }
      }
    },
    getPullRequest: (number: number) => getJson<PullRequest>(`pulls/${number}`),
    /** The first 100 paths that a pull request changes */
    async listChangedPaths(number: number) {
      const files = await getJson<
        { filename: string; previous_filename?: string }[]
      >(`pulls/${number}/files?per_page=100`)
      return files.flatMap((f) => [
        f.filename,
        ...(f.previous_filename === undefined ? [] : [f.previous_filename]),
      ])
    },
    async getTree(sha: string) {
      return (await getJson<{ tree: TreeEntry[] }>(`git/trees/${sha}`)).tree
    },
    async getBlob(sha: string) {
      const response = await request(`git/blobs/${sha}`, {
        accept: "application/vnd.github.raw+json",
      })
      return new Uint8Array(await response.arrayBuffer())
    },
    async hasRelease(tag: string) {
      const refs = await getJson<{ ref: string }[]>(
        `git/matching-refs/tags/${tag}`,
      )
      return refs.some((r) => r.ref === `refs/tags/${tag}`)
    },
    comment: (number: number, body: string) =>
      request(`issues/${number}/comments`, { method: "POST", body: { body } }),
    addLabel: (number: number, label: string) =>
      request(`issues/${number}/labels`, {
        method: "POST",
        body: { labels: [label] },
      }),
    close: (number: number) =>
      request(`pulls/${number}`, {
        method: "PATCH",
        body: { state: "closed" },
      }),
  }
}
