# Names

`sf1:a320u/acoustic-piano`: a SoundFont has one short name, and whoever is first gets it.

## Rules

- **First come, first served.** The account that submits the first file under a name holds it, and
  only it can submit more. Everybody else needs another name.
- **A name needs a SoundFont.** Names cannot be reserved. Ones that are only there to keep others
  out are removed, and then the name is free again.
- **Having a name does not mean being the original.** That is a separate list, `recommended.json`:
  files that maintainers found to be what their name says. Programs show who submitted a file, and
  can put recommended files first in searches.
- **Recommended does not mean official.** Most SoundFonts here were not submitted by their authors.
  Programs should not show anything that looks as if the author published or approved the file.
- **Maintainers can give a name to someone else**, in `names.json`: usually to the author of the
  SoundFont, or when a holder is gone. Whoever wants a name opens an issue.
- **Files never move.** After a change of hands, the files of the previous holder stay under the
  name with their hashes, and with who submitted them.

Others can publish their own lists of what is good, in the form of `recommended.json`: names with the
hash of the original, as `a320u@sha256:…`. They need nobody's permission.

## Why this is safe here

In most registries a name decides which code runs. So whoever gets a name gets the programs of
everybody who uses it, and disputes are dangerous. In 2016,
[a dispute about one npm package](https://blog.npmjs.org/post/141577284765/kik-left-pad-and-npm)
ended with its author deleting 273 packages, and builds everywhere failed.

A song names a file by its hash. Losing, winning or squatting a name changes what people find when
they search, and never what an existing song plays.

## Why not a name per user

`alice/a320u` has no disputes, but also nothing to win: no name is better than another, and nobody
can say "get it from `fluidr3`". Names that people want give them a reason to come, and one place
where a SoundFont is talked about, improved and argued about.

- [CocoaPods](https://blog.cocoapods.org/CocoaPods-Trunk/) gave each name to its first publisher,
  who can add others.
- [DefinitelyTyped](https://devblogs.microsoft.com/typescript/changes-to-how-we-manage-definitelytyped/)
  has one place per library, and more than 10,000 contributors.
- [crates.io](https://rust-lang.github.io/rfcs/3463-crates-io-policy-update.html) is first come, first
  served too. Squatting became a problem there, and its policy forbids names without content. That
  is why it is a rule here from the beginning.
