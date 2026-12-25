# How submissions are accepted

Everybody can open a pull request, and no person looks at most of them. So a submission can
contain anything, and the registry trusts none of it.

## What a submission is

`submissions/<login>/<id>/` with `font.json` and the original SoundFont in parts of 45 MB. There
are no split files in it. **The registry splits the SoundFont itself**, so every published
instrument comes from the original by construction, and there is no file to compare or trust.
The registry never downloads anything from an address in a submission.

## Steps

`submitted.yml` starts `accept.yml` for every submission. One run handles one pull request and starts
the next one. A schedule finds what was missed, but GitHub delays or drops scheduled runs.

| Job | Permission | What it does |
| --- | --- | --- |
| `verify` | read | Picks the oldest submission, downloads it through the GitHub API, splits it in a sandbox |
| `publish` | publish to npm | Publishes the finished package. Never sees the submission. |
| `record` | write to the repository | Commits `records/<id>/<package version>.json`, comments, closes the pull request |
| `build-index`, `publish-index` | read; publish to npm | Publishes `@sf1/index` |
| `delivery` | read | Finds every new instrument by its hash and downloads it from each mirror |

Pull requests that change anything outside `submissions/` are left to people. Submissions are
closed and not merged, so SoundFonts do not fill the history of the repository.

## Attacks

| Attack | Answer |
| --- | --- |
| Code in the pull request | Nothing of it is checked out or run. Workflows run from `main`. |
| Files that exploit or exhaust the splitter | Sandbox without network, with limits of memory and time. A crash is a rejection. |
| Huge or many files | Sizes are read from the tree before anything is downloaded. |
| Data hidden in the SoundFont | Output is written from scratch: samples, zones, generators, modulators and names. |
| Text that becomes HTML, a mention or a path | Names have no control characters and are escaped; ids only have `a-z0-9-`. |
| Submitting for somebody else | The directory must be the login of the author. |
| Taking over a name | Only the account that holds it can submit. The account id counts, because logins can be registered again. |
| Pushing another commit after a review | A review is for one commit hash. |
| Flooding the registry | 10 submissions per account in 24 hours. Others wait. Only people with access to the repository or a merged pull request have no limit. |
| Blocking the queue | A run that fails labels its pull request `needs-review`, and the next one continues. |

## What a program cannot decide

- **Whether a SoundFont is the original.** `fluidr3` is what its first submitter calls it, no more.
  Maintainers recommend files.
- **Whether the license is true.** Copies of what is in the registry are found, others are not.

## Copies and forks

Every instrument has a fingerprint (`src/fingerprint.ts`) of its samples, zones, generators and
modulators. Names, credits, programs and the layout of the file have no influence. Changing a
sample at all gives another fingerprint: this finds copies, not imitations.

- All instruments are in one other SoundFont: rejected.
- 10% or more of the samples are shared, with another license: a maintainer decides.
- Some samples are shared: accepted, and `related` in the record names the other SoundFonts.
