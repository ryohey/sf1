# Adding a SoundFont

You need [git](https://git-scm.com), [Node.js](https://nodejs.org) 22.18 or later, pnpm, and
the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.

```sh
git clone https://github.com/sf1-registry/soundfonts && cd soundfonts && pnpm install
pnpm sf1
```

This asks for the file and what to say about it, splits the SoundFont on your computer, and shows
what it would add. If you agree, it opens a pull request, from your fork if you cannot push here.

A program looks at the pull request within a few minutes. It splits the SoundFont again, and if it
gets the same, it publishes the SoundFont and merges the pull request. Otherwise a comment says why.

The description is what the SoundFont says about itself. If that is missing or unreadable, write
one: only what the SoundFont is, not which programs use it.

## Without questions

Scripts and AI agents give all answers as options:

```sh
pnpm sf1 submit my.sf2 --id my-soundfont --name "My SoundFont" \
  --author "Who made it" \
  --license CC-BY-4.0 --copyright "Copyright 2026 Who made it" --yes
```

In a terminal, `submit` asks for what is missing, unless there is `--yes`. Without a terminal it
never asks. `check` instead of `submit` does the same without sending anything, and `--help`
lists all options.

## What you may submit

- **You have the right to publish it.** The license allows everybody to redistribute modified
  copies, and `src/font.ts` lists the ones to choose from. Sounds from games, commercial
  libraries or hardware ROMs need the permission of their owner. The program cannot check this,
  so it is your responsibility. SoundFonts that break this rule are removed, and accounts can be
  blocked.
- For any other SoundFont, use `pnpm sf1 split`: the files work the same without the registry.
- At most 250 MB, 150 MB after splitting, and 10 submissions per day. Maintainers and
  contributors can submit any number. Contributors are people who had something else than a
  SoundFont merged here.

npm packages can rarely be deleted after three days. Do not submit what you may want to take back.

## Forks and copies

A changed version of another SoundFont is welcome under another name. The registry records which
samples it shares with others. A SoundFont is rejected if all its instruments are in another
one already, whatever their names are. If it shares many samples with one that has another
license, a maintainer decides.

## Names

[Whoever is first gets a name](docs/names.md), and only that account can submit more files under it.
If a name should be yours, for example because you made the SoundFont, open an issue.

## Updating

Submit the new file with the same id. Songs made with the old one keep its sound, because they
name files by their hash. If the new file is something else rather than an improvement, give it
another id. `--edition "v3.4 Final"` records what you call it.
