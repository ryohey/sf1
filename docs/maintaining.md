# Maintaining the registry

## Recommended SoundFonts

Songs made with a recommended SoundFont should sound the same in the future, so choose ones that
never have to be removed: the license and the origin of the samples are clear. Fame is not enough.
The author of SGM, for example, [says](https://www.vogons.org/viewtopic.php?p=1364382) that SGM v2.01
has sounds from commercial sample libraries.

Add a line to `recommended.json` in a pull request:

```json
["a320u@sha256:<of the original SoundFont>"]
```

Tests check that the SoundFont exists. After the merge, `archive.yml` stores the original
SoundFont and the npm package in a GitHub release, as a copy that does not depend on npm, and
starts the publication of the index. No program changes `recommended.json`.

## Giving a name to someone else

[Names](names.md) belong to their first submitter. To change that, add the new holder to
`names.json` and publish the index again with `gh workflow run accept.yml -f publish_index=true`:

```json
{ "a320u": { "owner": "ryohey", "ownerId": 1234567 } }
```

`gh api users/<login> --jq .id` shows the id. To free a name that is only taken to keep others out,
remove its files as below.

## Reviews

Pull requests with the label `needs-review` wait for a maintainer. The comment has the command
that accepts the commit. To try again without accepting, remove the label. To refuse, close it.

Do not merge SoundFonts by hand: they would not be published, and any other way than "Squash and
merge" would put the original into the history of `main` for good. To rule that out, only allow squash
merging in the settings of the repository.

## Correcting a description

Change it in the record, and publish the index again as above. The npm package of that version
keeps the old text.

## Removing a SoundFont

1. Add `"removed": "<reason>"` to its record and publish the index again with
   `gh workflow run accept.yml -f publish_index=true`. Its files leave the index,
   and nobody can submit it under that name again. Its names stay, with substitutes that share its samples, for
   songs that use it. Delete its release if it was recommended.
2. Delete the package version if npm still allows it: within 72 hours of publishing
   (`npm unpublish @sf1/soundfonts@<version>`). Later, ask npm support. Until then,
   `npm deprecate` shows a warning. CDNs can keep their copies.
3. Add the account id to `blocked.json` to stop further submissions.

## npm setup, once

CI publishes through [trusted publishing](https://docs.npmjs.com/trusted-publishers/), so there
is no token. It cannot create packages, so a member of the `@sf1` organization creates both with
npm 11.15 or later:

```sh
pnpm install
node src/ci/main-index.ts dist/index 0.0.1
npm publish ./dist/index
node src/ci/main-placeholder.ts dist/soundfonts
npm publish ./dist/soundfonts
npm trust github @sf1/index --repo sf1-registry/soundfonts --file accept.yml --allow-publish
npm trust github @sf1/soundfonts --repo sf1-registry/soundfonts --file accept.yml --allow-publish
```

npm drops a trusted publisher that is not used within two days, so submit the first SoundFont
right after.

## Checking the mirrors

`accept.yml` downloads every new instrument from each mirror and compares it with its record. To
do the same for everything that is published, run `gh workflow run delivery.yml`.

## Changing how SoundFonts are split

Songs name instruments by the hash of the file, so a change of the output breaks references to
files that people split themselves. Avoid it. If it has to be, raise `splitterVersion` in
`src/split.ts`. Published versions stay as they are.
