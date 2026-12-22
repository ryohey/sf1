# Naming an instrument in a song

A reference tells a program which instrument a song was made with, today and in many years. The
format is version 1 and final once programs use it: a change that old programs would
misunderstand needs another prefix than `sf1:`.

```
sf1:ryohey/a320u/acoustic-piano@sha256:3d1418e4…0b93
sf1:@sha256:3d1418e4…0b93?title=Harp&font=Minecraft%20Pack
```

The two halves have different jobs. **The hash tells a program whether it has the same file.
The names let people find the sound when that file is gone**: hosts disappear, SoundFonts are
taken down and come back in a collection, and nobody can look for a hash.

- `sha256`, required: the hash of the SoundFont file with this one instrument, as 64
  lower-case hexadecimal digits.
- The path: what a registry calls it, as `<owner>/<font>/<instrument>`.
- `title`: the name of the instrument. **Writers must add it if there is no path**, and should
  add it if the instrument has a name that the path cannot spell, such as a Japanese one.
- `font`: the name of the SoundFont or pack, as people would ask for it. Writers should add it
  if there is no path. The file name is better than nothing.

- `from`: the name of the registry that the path is from, if it is not sf1. It is for people: a
  program shows it, and never contacts or adds a registry because of it.

The hash is of the split file, not of the original SoundFont. There is more than one way to
split a SoundFont, and another version of the splitter can make other files. Those are other
instruments with other hashes, published next to the old ones, which stay. So the splitter can
improve without changing a song.

`sf1:` is the name of this format, not of a place. The path is from the sf1 registry unless
`from` names another one. Every program and every user decides
[which registries to ask](registries.md).

There is no version number. See [below](#why-there-is-no-version-number).

## Grammar

```abnf
reference  = "sf1:" [path] "@sha256:" 64hexdigit ["?" parameter *("&" parameter)]
                                                            ; at most 4096 characters
path       = slug "/" slug "/" slug
slug       = 1*alnum *("-" 1*alnum)                         ; owner: at most 39, font: at most 50
parameter  = key "=" 1*(ALPHA / DIGIT / "." / "_" / "~" / "-" / "%" 2upperhex)
key        = lower *(lower / DIGIT / "-")
hexdigit   = DIGIT / %x61-66
alnum      = lower / DIGIT
lower      = %x61-7A
upperhex   = DIGIT / %x41-46
```

All literals are case-sensitive. Values are percent-encoded UTF-8. A program that reads a
reference:

- **Refuses what does not match exactly.** It does not trim, change case, or repair anything.
- Refuses a parameter that occurs twice, and invalid UTF-8.
- Ignores parameters it does not know, so that new ones can be added.
- Never refuses a reference because of its `title`, `font` or `from`, or because it has none.

`src/reference.ts` is an implementation without dependencies.
`test/reference-vectors.json` has valid and invalid examples for tests in other languages.

## In MIDI files

A text event (`FF 01`) has a reference, one space, and the MIDI channel from 1 to 16:

```
sf1:ryohey/a320u/acoustic-piano@sha256:3d1418e4…0b93 channel=1
```

- The event acts like a program change: from its tick on, the channel plays this instrument,
  until the next reference or a later program change. At the same tick, the reference wins.
- Writers put it at the start of the track, and always also write bank and program changes
  with a similar General MIDI sound, for programs that do not know references.
- If all channel events of a track have one channel, the reference is for that channel, whatever
  `channel` says: other programs change channels without knowing about the text. `channel` counts
  when a track has several channels, as in format 0 files.

Text was chosen over a sequencer-specific event (`FF 7F`) because people and future programs can
read it without a description, and because `FF 7F` starts with a manufacturer ID, which sf1 does
not have. The drawback is that some players show it: TiMidity++ prints text events.

## Finding the file

1. Look for the hash in the local collection.
2. Look for it in the [registries](registries.md) that the *user* has, in their order. It does not
   matter which one has the file, because the hash is the same. A reference never contains an
   address, and a program must not accept one.
3. Otherwise the instrument is missing. Play the General MIDI sound and
   [help to find a substitute](#when-it-is-missing).

Compute the SHA-256 of every file from steps 1 and 2. Another file is not the one that the song
means, and can only be used as a substitute.

## When it is missing

This is normal, not an error, and a slightly different sound is much better than none. Do not
stop at "not found":

- **Say the names**, not only the hash, in a form that can be copied: "Harp from Minecraft Pack
  is missing". That is what people can search for or ask others.
- **Offer candidates**, best first:
  1. `substitutes` of the hash in the index. The registry knows the samples of SoundFonts it had to
     remove, and lists others with the same ones.
  2. Instruments in the collection with a similar `title`, `font` or path.
  3. Any other instrument or file that the user picks.
- **Let the user listen and choose.** A program may only choose by itself if the index says
  `isSameSound`, and shows that it did.
- **Remember the choice** in the settings of the user, for this hash, so that it works in every
  song. When somebody adds a SoundFont to the collection, look again for what is missing.
- **Keep the reference in the song** as it is, unless the user replaces it. The next person may
  have the original.

## Safety

Songs come from strangers. These rules keep a song from contacting a server that it chose, or
from passing off another sound as the original.

- The song never chooses a substitute. The index or the user does.
- A substitute is always shown as one.
- A matching hash means that the file is the one the author of the song used. It does not mean
  that it is harmless: read SoundFonts with limits of size and memory.
- `title`, `font`, `from` and the path are claims of whoever wrote the song. Show them as text, without
  control and direction characters, and not as a sign of origin.
- Downloading tells the CDN who opened the song. Let people turn it off.
- Shortened hashes are fine to show, and to search in a collection. They never replace the
  comparison of all 64 digits, because short ones can be forged.

## Why it looks like this

| Decision | Learned from |
| --- | --- |
| No addresses, only registry names | Deno moved from [URL imports to `jsr:` names](https://deno.com/blog/http-imports), because the least reliable host decides whether a program runs. npm 12 [refuses git and URL dependencies](https://web-hub.aliz.ai/blog/npm-v12-breaking-changes) by default. Changed addresses in [lockfiles](https://snyk.io/blog/why-npm-lockfiles-can-be-a-security-blindspot-for-injecting-malicious-modules/) are easy to miss. |
| Names are required too | SoundFonts vanish and come back in other collections, where only their names or samples can be found. |
| The hash is required | [Subresource Integrity](https://www.w3.org/TR/SRI-2/) loads a resource without a check if the hash is missing or unknown. Here that is an invalid reference. |
| Only the hash decides if a file is the same | [RFC 6920](https://www.rfc-editor.org/rfc/rfc6920.html) compares names by hash and ignores the location, which anyone can write. |
| Full hash | RFC 6920: names below about 100 bits are rarely secure. |
| Name and hash in one, no tags or official short names | Container images use the same form, `name@sha256:…`. A song has to mean the same later, and short names can point to another file. |
| Owner is always part of the name | [Flat names](https://nesbitt.io/2026/02/14/package-management-namespaces) invite squatting. An owner's login [can be registered again](https://github.blog/security/supply-chain-security/how-to-stay-safe-from-repo-jacking/) by someone else, which the registry stops with account ids, and the hash for everybody else. |
| Lower-case ASCII names | npm [gave up upper-case letters](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules) after confusion between names. Look-alike letters of other alphabets are not possible. |
| One spelling, nothing repaired | Implementations of [package URLs](https://github.com/package-url/purl-spec/issues/408) mostly differ in percent-encoding. |

## Why there is no version number

SoundFonts have no culture of version numbers. Nine files were compared sample by sample in
December 2026:

- **A new version can be another collection.** All but 1% of the samples of "Yamaha XG Sound Set"
  are in its version 2.0, but 47% of the samples there are new. Some are the same as in A320U and
  GeneralUser GS.
- **Names move.** In MuseScore General 0.1.6, `MuseScore_General.sf2` became
  [the name of another, smaller SoundFont](https://people.debian.org/~tg/sf/MuseScore_General_Lite/changelog),
  and the previous one was renamed. People
  [could not tell files with the same name apart](https://musescore.org/en/node/308503).
- **Forks are normal.** 35% of the samples of MuseScore General are byte for byte those of
  FluidR3 GM. TimGM6mb has a "fixed-5" and a
  ["version 6"](https://discuss.haiku-os.org/t/a-really-fixed-timgm-sound-font-version-6-to-add-to-haikuports-if-possible/19183)
  by other people than its author.
- **Numbers do not sort.** GeneralUser GS went
  [1.35, 1.4, 1.43, 1.44, …, 1.47, 1.471](https://musescore.org/sites/musescore.org/files/2019-04/CHANGELOG.txt).

So a number would promise something that nobody keeps. The registry has every submitted file
under its hash, and `edition` for what the author calls it, as text without a meaning.

## Alternatives

[Package URLs](https://ecma-tc54.github.io/ECMA-427/) (`pkg:`, ECMA-427) were considered. They
need a package name, which an instrument from a local collection does not have, and they name
packages instead of files.

`sf1:` is not registered as a URI scheme, and is not needed as one inside MIDI files. Under a
[draft](https://datatracker.ietf.org/doc/html/draft-hardie-bcp35-update-01) for the registration
rules, names need at least four characters, so links that open a program should use another name.
