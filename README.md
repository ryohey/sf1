# sf1

A public registry of SoundFont instruments for JavaScript and MIDI software.

A SoundFont is usually one large file, even when a song needs three of its sounds. sf1
splits SoundFonts into one small file per instrument, describes each one in JSON, and
publishes them as npm packages. CDNs that mirror npm, such as jsDelivr and unpkg, serve the
files, so sf1 runs no server of its own.

The main goal is that a song made with a well-known SoundFont still finds the same sounds years
later: published files never change, their hash is part of the song, and recommended SoundFonts have
a second copy outside npm.

```js
import { instruments } from "https://cdn.jsdelivr.net/npm/@sf1/soundfonts@1.12.0/index.js"

const { url, metadataUrl } = instruments["acoustic-piano"]
const metadata = await (await fetch(metadataUrl)).json() // zones, envelopes, samples
const soundFont = await (await fetch(url)).arrayBuffer() // a complete SoundFont
```

## Naming an instrument

- **The sha256 of its file** identifies an instrument, whether it is in the registry or not.
  Everybody who splits the same SoundFont with the same version gets the same files, so a song can store the hash
  and find the sound in a local collection. `sound` in the JSON is the same for files that
  sound the same but have other names or credits.
- **`piano/grand`** is what the registry calls it: SoundFont, instrument. Names go to
  [whoever is first](docs/names.md).
- **Recommended** files are the ones that maintainers of this registry found to be what their name
  says. The authors of the SoundFonts have no part in that.

Songs store the hash and the name in [one line of text](docs/reference.md):
`sf1:piano/grand@sha256:…`. The hash finds the same file, and the name helps people to find
[a substitute](docs/reference.md#when-it-is-missing) when it is gone. There are no version numbers, because SoundFonts
[do not have reliable ones](docs/reference.md#why-there-is-no-version-number).

## Packages

| Package | Content |
| --- | --- |
| `@sf1/soundfonts` | Every version is one SoundFont: `index.js`, `manifest.json`, `instruments/` |
| `@sf1/index` | `index.json`: SoundFonts, their files, and which ones are recommended. `hashes/`: finds a file by its sha256 |

[docs/format.md](docs/format.md) describes the files.

## Splitting a SoundFont for yourself

```sh
pnpm install
pnpm sf1 split my.sf2 --out my-collection
```

Nothing is sent anywhere.

## Adding a SoundFont to the registry

`pnpm sf1` asks a few questions, splits the SoundFont on your computer and opens a pull request.
A program checks the result and merges it. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

- `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`
- [docs/acceptance.md](docs/acceptance.md): how submissions are processed, and why it is safe
- [docs/registries.md](docs/registries.md): using other registries, and running one
- [docs/names.md](docs/names.md): who gets a name, and what recommended means
- [docs/maintaining.md](docs/maintaining.md): recommended files, names, reviews, removals, npm setup

## License

The code is MIT. Each SoundFont keeps its own license, which is in its package.
