# Package format

`formatVersion` in `manifest.json` is 1. It changes when a field changes its meaning.

## manifest.json

The SoundFont (`id`: its name in the registry, `owner`: who submitted it, name, author, license, `sourceSha256` of the original file) and its
`instruments`:

| Field | Meaning |
| --- | --- |
| `id` | Unique in the SoundFont. Made from the preset name. |
| `file`, `metadata` | Paths of the SoundFont and the JSON file |
| `format` | `sf2` or `sf3` |
| `size` | Of the SoundFont |
| `sha256` | Of the SoundFont. Identifies the instrument, wherever the file comes from. |
| `sound` | The same for files that sound the same, whatever their names and credits |
| `isDrum`, `bank`, `program` | Where the preset was in the original SoundFont |

`index.js` exports the same data as `font` and `instruments`, with absolute addresses in
`url` and `metadataUrl`. Bundlers find the files through `import.meta.url`.

The files depend only on the original SoundFont and on `splitterVersion`, not on what the
submitter wrote. Splitting it yourself with `sf1 split` gives the same hashes. A new
splitter version can give others: submit the SoundFont again to publish them next to the old ones. An original with
another name or copyright inside gives another `sha256` and the same `sound`.

## instruments/*.sf2 and *.sf3

A complete SoundFont with one preset at bank 0, program 0. Drum kits stay in the drum bank,
at program 0. Each instrument uses the smaller of two formats:

- **sf2**: SoundFont 2, with 16-bit PCM samples.
- **sf3**: the same structure with version 3 and Ogg Vorbis samples. The SoundFont
  specification does not contain it, but MuseScore, FluidSynth and SpessaSynth read it. All
  samples of a file are compressed: FluidSynth 2.3 at times fails to load files that mix both.

An instrument stays SF2 when Vorbis would change the level of one of its samples.
Samples that Vorbis would push over full scale are made slightly quieter (at most 1.5 dB),
because players that decode to 16 bits, such as FluidSynth, play them with loud clicks. Both
sides of a stereo sound change by the same amount.

The registry checks the structure of every file against the SoundFont 2.04 specification
(`src/validate.ts`), and tests load files in FluidSynth. Properties of the samples
themselves, such as loops shorter than the 32 points the specification asks for, are kept
from the original.

## instruments/*.json

What the SoundFont contains, for JavaScript:

- `sha256`, `sound`: as in the manifest.
- `zones`: which sample plays for which keys and velocities, its root key, its loop, and the
  SoundFont generators (envelopes, filter, LFOs, tuning) that differ from their default.
  Preset and instrument levels are already combined. Values are in the units of the
  SoundFont 2.04 specification.
- `samples`: sample rate, loop points, and `offset` and `length` of the audio in the
  SoundFont. `format: "ogg"` is a complete Ogg Vorbis file; `s16le` is mono PCM.
  Compressed samples end with 256 frames of silence that `frames` does not count, because
  browsers cut the end of a stream.

Modulators are only in the SoundFont.

## @sf1/index

This is a [registry](registries.md) that programs can read.

- `registry.json`: its name, and the addresses to put in front of `file`.
- `index.json`: the SoundFonts, with the files submitted under each name, by whom, and which are
  recommended.
- `hashes/<first two digits>.json`: what is known about a file, by its `sha256`: `name`, `font`, `owner`,
  and `file`, which here is `<package>@<version>/<path>`. Files that were removed have `substitutes` instead: up to
  five others with the same sound or at least half of its samples.

## Why the audio is a separate file

MIDI.js puts the audio into JavaScript as base64. That makes it a third larger, has to be
decoded before use, and only works in JavaScript. With positions in the JSON, JavaScript
still needs no SoundFont parser, and synthesizers in any language can load the same file.
