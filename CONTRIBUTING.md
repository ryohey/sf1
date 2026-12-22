# Adding a SoundFont

You need [git](https://git-scm.com), [Node.js](https://nodejs.org) 22.18 or later, pnpm, and
the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.

```sh
git clone https://github.com/ryohey/sf1 && cd sf1 && pnpm install
pnpm sf1 submit my.sf2 --id my-soundfont --version 1.0.0 --name "My SoundFont" \
  --description "What it contains, in one sentence" --author "Who made it" \
  --license CC-BY-4.0 --copyright "Copyright 2026 Who made it"
```

This splits the SoundFont on your computer, reports problems, and opens a pull request from
your fork. `check` instead of `submit` only does the first two.

A program looks at the pull request within about 15 minutes. If it accepts the SoundFont, it
publishes `<your login>/my-soundfont@1.0.0` and closes the pull request. Otherwise a comment
says why.

## What you may submit

- **You have the right to publish it.** The license allows everybody to redistribute modified
  copies, and `src/font.ts` lists the ones to choose from. Sounds from games, commercial
  libraries or hardware ROMs need the permission of their owner. The program cannot check this,
  so it is your responsibility. SoundFonts that break this rule are removed, and accounts can be
  blocked.
- For any other SoundFont, use `pnpm sf1 split`: the files work the same without the registry.
- At most 200 MB, 120 MB after splitting, and 10 versions per day.

npm packages can rarely be deleted after three days. Do not submit what you may want to take back.

## Forks and copies

A changed version of another SoundFont is welcome under your name. The registry records which
samples it shares with others. A SoundFont is rejected if all its instruments are in another
one already, whatever their names are. If it shares many samples with one that has another
license, a maintainer decides.

## Updating

Submit again with the same id and a higher version. Published versions never change.
