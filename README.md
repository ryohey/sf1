# sf1

A public registry of SoundFont instruments for JavaScript and MIDI software.

A SoundFont is usually one large file, even when a song needs three of its sounds. sf1
splits SoundFonts into one small file per instrument, describes each one in JSON, and
publishes them as npm packages. CDNs that mirror npm, such as jsDelivr, serve the files, so
sf1 runs no server of its own.

```js
import { instruments } from "https://cdn.jsdelivr.net/npm/@sf1/a320u@1.0.0/index.js"

const { url, metadataUrl } = instruments["acoustic-piano"]
const metadata = await (await fetch(metadataUrl)).json() // zones, envelopes, samples
const soundFont = await (await fetch(url)).arrayBuffer() // a complete SoundFont
```

## Instrument references

`a320u@1.0.0/acoustic-piano` names an instrument: SoundFont, version, instrument. Published
versions never change, so a song that stores a reference keeps its sound.

## Packages

| Package | Content |
| --- | --- |
| `@sf1/<id>` | One SoundFont: `index.js`, `manifest.json`, `instruments/*.json`, `instruments/*.sf2` or `.sf3` |
| `@sf1/index` | `index.json`: the SoundFonts in the registry |

[docs/format.md](docs/format.md) describes the files.

## Adding a SoundFont

See [CONTRIBUTING.md](CONTRIBUTING.md). Every SoundFont is reviewed: sf1 is a collection of
instruments, not a place to host files.

## Development

- `pnpm sf1 build a320u`: build a package into `dist/`
- `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`

## License

The code is MIT. Each SoundFont keeps its own license, in `fonts/<id>/LICENSE`.
