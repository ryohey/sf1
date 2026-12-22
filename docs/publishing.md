# Publishing

Merging into `main` publishes every new version through
[trusted publishing](https://docs.npmjs.com/trusted-publishers/). There is no npm token.

`publish.yml` has two jobs. The first one reads the submitted SoundFonts and has no
permissions. The second one may publish, and only handles the finished packages.

## First version of a package

CI cannot create a package, so a member of the `@sf1` organization on npm does it once, with
npm 11.15 or later. The summary page of the `publish` run lists the packages this applies to.

```sh
pnpm sf1 build <id>
npm publish ./dist/<id>
npm trust github @sf1/<id> --repo ryohey/sf1 --file publish.yml --allow-publish
```

Run the workflow again afterwards, so that the index lists the SoundFont. The first time, that
builds `@sf1/index`. Create that package the same way:

```sh
pnpm sf1 build --unpublished --index-version 1.0.0
npm publish ./dist/index
npm trust github @sf1/index --repo ryohey/sf1 --file publish.yml --allow-publish
```

## Changing how SoundFonts are split

Raise `splitterVersion` in `src/split.ts` when the output changes. Published versions stay as
they are; raise the version of a SoundFont to publish it again.
