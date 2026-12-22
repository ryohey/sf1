# Naming an instrument in a song

A reference tells a program which instrument a song was made with, today and in many years. The
format is version 1 and final once programs use it: a change that old programs would
misunderstand needs another prefix than `sf1:`.

```
sf1:ryohey/a320u@1.0.0/acoustic-piano?sha256=3d1418e4…0b93
sf1:?sha256=3d1418e4…0b93&title=Minecraft%20Harp
```

- `sha256`, required: the hash of the SoundFont file with this one instrument, as 64
  lower-case hexadecimal digits. **It alone identifies the instrument.**
- The path, optional: where the sf1 registry has the file, as
  `<owner>/<font>@<version>/<instrument>`.
- `title`, optional: what to call the instrument when the file is missing.

## Grammar

```abnf
reference  = "sf1:" [path] "?" parameter *("&" parameter)   ; at most 1024 characters
path       = slug "/" slug "@" number "." number "." number "/" slug
slug       = 1*alnum *("-" 1*alnum)                         ; owner: at most 39, font: at most 50
number     = "0" / (%x31-39 *5DIGIT)
parameter  = key "=" 1*(ALPHA / DIGIT / "." / "_" / "~" / "-" / "%" 2upperhex)
key        = lower *(lower / DIGIT / "-")
alnum      = lower / DIGIT
lower      = %x61-7A
upperhex   = DIGIT / %x41-46
```

All literals are case-sensitive. Values are percent-encoded UTF-8. A program that reads a
reference:

- **Refuses what does not match exactly.** It does not trim, change case, or repair anything.
- Refuses a parameter that occurs twice, and invalid UTF-8.
- Ignores parameters it does not know, so that new ones can be added.
- Never refuses a reference because of its `title`.

`src/reference.ts` is an implementation without dependencies.
`test/reference-vectors.json` has valid and invalid examples for tests in other languages.

## In MIDI files

A text event (`FF 01`) has a reference, one space, and the MIDI channel from 1 to 16:

```
sf1:ryohey/a320u@1.0.0/acoustic-piano?sha256=3d1418e4…0b93 channel=1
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

Songs come from strangers. A program that follows these rules cannot be made to play another
sound, or to contact a server that the song chose.

1. Look for the hash in the local collection.
2. If there is a path, look for it in the registry that the *program* is configured with. A
   reference never contains an address, and a program must not accept one.
3. If the path is unknown or its file has another hash, look the hash up in `hashes.json` of
   `@sf1/index`.
4. **Compute the SHA-256 of every downloaded or received file, and only use it if it is the one
   in the reference.** There is no "use it anyway" for a different file under the same reference.
5. Otherwise play the General MIDI sound, and show what is missing.

Also:

- Two references are the same instrument if and only if their `sha256` is the same.
- A matching hash means that the file is the one the author of the song used. It does not mean
  that it is harmless: read SoundFonts with limits of size and memory.
- `title` and the owner are claims of whoever wrote the song. Show the title as text, without
  control and direction characters, and not as a sign of origin.
- Downloading tells the CDN who opened the song. Let people turn it off.
- Shortened hashes are fine to show, and to search in a collection. They never replace the
  comparison of all 64 digits, because short ones can be forged.

## Why it looks like this

| Decision | Learned from |
| --- | --- |
| No addresses, only registry names | Deno moved from [URL imports to `jsr:` names](https://deno.com/blog/http-imports), because the least reliable host decides whether a program runs. npm 12 [refuses git and URL dependencies](https://web-hub.aliz.ai/blog/npm-v12-breaking-changes) by default. Changed addresses in [lockfiles](https://snyk.io/blog/why-npm-lockfiles-can-be-a-security-blindspot-for-injecting-malicious-modules/) are easy to miss. |
| The hash is required | [Subresource Integrity](https://www.w3.org/TR/SRI-2/) loads a resource without a check if the hash is missing or unknown. Here that is an invalid reference. |
| The hash alone is the identity | [RFC 6920](https://www.rfc-editor.org/rfc/rfc6920.html) compares names by hash and ignores the location, which anyone can write. |
| Full hash | RFC 6920: names below about 100 bits are rarely secure. |
| Exact versions, no ranges, tags or official short names | A song has to mean the same later. Short names can point to another version. |
| Owner is always part of the name | [Flat names](https://nesbitt.io/2026/02/14/package-management-namespaces) invite squatting. An owner's login [can be registered again](https://github.blog/security/supply-chain-security/how-to-stay-safe-from-repo-jacking/) by someone else, which the registry stops with account ids, and the hash for everybody else. |
| Lower-case ASCII names | npm [gave up upper-case letters](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules) after confusion between names. Look-alike letters of other alphabets are not possible. |
| One spelling, nothing repaired | Implementations of [package URLs](https://github.com/package-url/purl-spec/issues/408) mostly differ in percent-encoding. |

[Package URLs](https://ecma-tc54.github.io/ECMA-427/) (`pkg:`, ECMA-427) were considered. They
need a package name, which an instrument from a local collection does not have, and they name
packages instead of files.

`sf1:` is not registered as a URI scheme, and is not needed as one inside MIDI files. Under a
[draft](https://datatracker.ietf.org/doc/html/draft-hardie-bcp35-update-01) for the registration
rules, names need at least four characters, so links that open a program should use another name.
