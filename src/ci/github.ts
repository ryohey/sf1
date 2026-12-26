import { setTimeout } from "node:timers/promises"

export interface PullRequest {
  number: number
  state: string
  draft: boolean
  /** Null when the account was deleted */
  user: { login: string; id: number } | null
  /** How the user is connected to the repository, such as "MEMBER" or "NONE" */
  author_association: string
  /** The repository is null when it was deleted */
  head: { sha: string; ref: string; repo: { full_name: string } | null }
  base: { ref: string }
  labels: { name: string }[]
}

interface ClosedPullRequest extends PullRequest {
  updated_at: string
  merged_at: string | null
}

/** What a commit changes since it left main */
interface Comparison {
  total_commits: number
  /** Up to 250 */
  commits: { sha: string; parents: { sha: string }[] }[]
  /** Up to 300. A renamed file has the status "renamed". */
  files: { filename: string; status: string }[]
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
    /** Below the repository, unless it starts with a slash */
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
      `https://api.github.com${path.startsWith("/") ? "" : `/repos/${repository}/`}${path}`,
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
    compareWithMain: (commit: string) =>
      getJson<Comparison>(`compare/main...${commit}`),
    /** Pull requests that were merged after a time */
    async listMergedSince(since: Date) {
      const all: ClosedPullRequest[] = []
      for (let page = 1; ; page++) {
        const items = await getJson<ClosedPullRequest[]>(
          `pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page=${page}`,
        )
        // Merging updates a pull request, so older updates cannot be of interest
        const recent = items.filter((i) => Date.parse(i.updated_at) >= +since)
        all.push(...recent)
        if (recent.length < 100) {
          return all.filter(
            (i) => i.merged_at !== null && Date.parse(i.merged_at) >= +since,
          )
        }
      }
    },
    /** Whether somebody has a merged pull request without a label */
    async hasMergedWithout(login: string, label: string) {
      const query = `repo:${repository} is:pr is:merged author:${login} -label:${label}`
      const { total_count } = await getJson<{ total_count: number }>(
        `/search/issues?q=${encodeURIComponent(query)}&per_page=1`,
      )
      return total_count > 0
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
    /**
     * Merges as one commit, unless the pull request has other commits by now.
     * Other commits in it, such as the one with the SoundFont, stay out of main.
     */
    async squash(
      number: number,
      commit: string,
      title: string,
      message: string,
    ) {
      for (let attempt = 1; ; attempt++) {
        try {
          await request(`pulls/${number}/merge`, {
            method: "PUT",
            body: {
              merge_method: "squash",
              sha: commit,
              commit_title: title,
              commit_message: message,
            },
          })
          return
        } catch (e) {
          // GitHub refuses for a moment after every change of main
          if (attempt === 4) {
            throw e
          }
          await setTimeout(attempt * 5000)
        }
      }
    },
    /**
     * Deletes the branch of a pull request, if it is in this repository and
     * still at the commit. The repository is set to do that after a merge, but
     * the branch of #87, which a workflow merged, was still there.
     */
    async deleteBranch(number: number, commit: string) {
      const { head } = await getJson<PullRequest>(`pulls/${number}`)
      if (head.repo?.full_name !== repository) {
        return
      }
      const path = `heads/${head.ref.split("/").map(encodeURIComponent).join("/")}`
      const { object } = await getJson<{ object: { sha: string } }>(
        `git/ref/${path}`,
      )
      if (object.sha === commit) {
        await request(`git/refs/${path}`, { method: "DELETE" })
      }
    },
    close: (number: number) =>
      request(`pulls/${number}`, {
        method: "PATCH",
        body: { state: "closed" },
      }),
  }
}
