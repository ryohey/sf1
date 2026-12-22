# Adding a SoundFont

1. Put the SF2 or SF3 file at a public https address that will not change, such as a release
   of a GitHub repository of yours. Do not add it to this repository.
2. Create `fonts/<id>/font.yaml`. The id is lower-case letters, digits and hyphens, and
   becomes the package name `@sf1/<id>`.

   ```yaml
   name: My SoundFont
   version: 1.0.0
   description: What it contains, in one sentence.
   author: Who made it
   license: CC-BY-4.0
   copyright: Copyright 2026 Who made it
   source:
     url: https://github.com/you/my-soundfont/releases/download/v1/my.sf2
     sha256: the output of `sha256sum my.sf2`
   ```

3. Add the full license text as `fonts/<id>/LICENSE`.
4. Run `pnpm install && pnpm sf1 build <id>`, and open a pull request. The check lists the
   instruments and their sizes on its summary page.

## What is accepted

- The license allows redistribution of modified copies. `src/definition.ts` has the list.
- You made the samples, or you can say where they come from. Sounds taken from games,
  commercial libraries or hardware ROMs are not accepted without permission of the owner.
- The split package stays below 140 MB.

npm packages can rarely be removed after three days, so this is checked before merging.

## Updating a SoundFont

Change `source` and raise `version`. A published version never changes.
