# How submissions are accepted

Everybody can open a pull request, and no person looks at most of them. So a submission can
contain anything, and the registry trusts none of it.

## What a submission is

A pull request that adds one file, `records/<id>/<package version>.json`. The command line tool
makes it: the record has what the submitter says about the SoundFont, and the hash of every
instrument after splitting.

The original SoundFont is in the same pull request, but not in its result. The first commit adds it
in parts of 45 MB, as `submissions/<login>/<id>/source.sf2.000` and so on, and the second one
removes it again and adds the record. Pull requests are merged as one commit, so `main` only gets the
record. The original stays in the pull request, and `commit` in the record names the commit.

**The registry splits the original again**, and the record has to be the same to the byte. What
goes to npm is what the registry made. So every published instrument comes from the original by
construction. The registry never downloads anything from an address in a submission.

The version of the package is the time of the submission: `1.20261225.93000` is from 09:30:00 UTC on
2026-12-25. Older versions, such as `1.36.0`, have the number of their pull request instead.

## Steps

`submitted.yml` starts `accept.yml` for every submission. One run handles one pull request and starts
the next one. A schedule finds what was missed, but GitHub delays or drops scheduled runs.

| Job | Permission | What it does |
| --- | --- | --- |
| `verify` | read | Picks the oldest submission, downloads it through the GitHub API, splits it in a sandbox, compares the record |
| `publish` | publish to npm | Publishes the finished package. Never sees the submission. |
| `merge` | write to the repository | Merges the pull request and deletes its branch, or comments why not |
| `build-index`, `publish-index` | read; publish to npm | Publishes `@sf1/index` |
| `delivery` | read | Finds every new instrument by its hash and downloads it from each mirror |

Only pull requests that add records, and do nothing else, are merged by the program. All others
are left to people, also those that change a record.

## Attacks

| Attack | Answer |
| --- | --- |
| Code in the pull request | Nothing of it is checked out or run. Workflows run from `main`. |
| Files that exploit or exhaust the splitter | Sandbox without network, with limits of memory and time. A crash is a rejection. |
| Huge or many files | Sizes are read from the tree before anything is downloaded. |
| Data hidden in the SoundFont | Output is written from scratch: samples, zones, generators, modulators and names. |
| Text that becomes HTML, a mention or a path | Names have no control characters and are escaped; ids only have `a-z0-9-`. |
| Changing something else along with the record | The program asks what the commit changes, not the pull request. It has to be exactly one new file, without merge commits. |
| Pushing another commit while the program works | GitHub only merges the commit that was verified. |
| A record that does not belong to the SoundFont | The registry makes the record again. Any difference is a rejection. |
| A wrong time, to get before others | It has to be recent, and later than the other files under the name. Names go to whoever is merged first. |
| Text in the commit messages | The merged commit has a message from the registry. |
| Submitting for somebody else | The owner in the record must be the author of the pull request. |
| Taking over a name | Only the account that holds it can submit. The account id counts, because logins can be registered again. |
| Pushing another commit after a review | A review is for one commit hash. |
| Flooding the registry | 10 submissions per account in 24 hours. Others wait. Only people with access to the repository, or with a merged pull request that is not a SoundFont, have no limit. The label `submission` tells them apart. |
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
- Some samples are shared: accepted, and a comment names the other SoundFonts.
