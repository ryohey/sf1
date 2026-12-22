# Package format

`formatVersion` in `manifest.json` is 1. It changes when a field changes its meaning.

## manifest.json

The SoundFont (name, author, license, source with sha256) and its `instruments`:

| Field | Meaning |
| --- | --- |
| `id` | Unique in the SoundFont. Made from the preset name. |
| `file`, `metadata` | Paths of the SF3 and the JSON file |
| `size`, `sha256` | Of the SF3 file |
| `isDrum`, `bank`, `program` | Where the preset was in the original SoundFont |

`index.js` exports the same data as `font` and `instruments`, with absolute addresses in
`url` and `metadataUrl`. Bundlers find the files through `import.meta.url`.

## instruments/*.sf3

A complete SoundFont with one preset at bank 0, program 0. Drum kits stay in the drum bank,
at program 0. Samples are Ogg Vorbis, or 16-bit PCM where Vorbis would be larger or change
the level of the sound.

## instruments/*.json

What the SF3 file contains, for JavaScript:

- `zones`: which sample plays for which keys and velocities, its root key, its loop, and the
  SoundFont generators (envelopes, filter, LFOs, tuning) that differ from their default.
  Preset and instrument levels are already combined. Values are in the units of the
  SoundFont 2.04 specification.
- `samples`: sample rate, loop points, and `offset` and `length` of the audio in the SF3
  file. `format: "ogg"` is a complete Ogg Vorbis file; `s16le` is mono PCM.
  Compressed samples end with 256 frames of silence that `frames` does not count, because
  browsers cut the end of a stream.

Modulators are only in the SF3 file.

## Why the audio is a separate file

MIDI.js puts the audio into JavaScript as base64. That makes it a third larger, has to be
decoded before use, and only works in JavaScript. With positions in the JSON, JavaScript
still needs no SoundFont parser, and synthesizers in any language can load the same file.
