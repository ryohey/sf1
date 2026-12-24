# Registries

A song that names an instrument must outlive this registry. So `sf1:` does not mean
"at github.com/sf1-registry/soundfonts": a registry is a directory of files that anybody can publish, and
programs have a list of them that the user can change.

## What a registry is

Static files below one HTTPS address, or in a local directory:

| File | Content |
| --- | --- |
| `registry.json` | `formatVersion`: 1, `name`, and `files`: addresses to put in front of `file` |
| `hashes/<first two digits>.json` | [What is known about each file](format.md#sf1index), by its `sha256`. All 256 exist. |
| `index.json` | Optional: the list of SoundFonts, for browsing |

`files` has at least one HTTPS address that ends with `/`. A program tries them in this order.
Relative addresses such as `./` are allowed, so a registry can have everything in one place.

The sf1 registry is the npm package `@sf1/index`, at `https://cdn.jsdelivr.net/npm/@sf1/index/`
and `https://unpkg.com/@sf1/index/`. npm is how this one is hosted, and not part of the format.

## Rules for programs

- **Have a list of registries, not one constant.** Start with sf1. Let the user add, order, turn
  off and remove them, sf1 included. Each one can have several addresses, as mirrors.
- **Only the user adds a registry**, by typing or opening its address and confirming it. A song, a
  SoundFont or another registry cannot add one. If a song has an unknown `from`, show the name.
- **Ask in the order of the list, and check the hash of every file.** A registry can fail to have a
  file, but it cannot pass off another one, so a mirror needs no more trust than the original.
- **Names are not looked up across registries.** `piano` can be something else in another one.
  Only hashes mean the same everywhere. Show the registry next to a name.
- `isRecommended` and `substitutes` are the opinion of the registry. Show whose it is.
- Show the name that the user gave the registry, or its address, when it matters who it is: a
  registry can call itself anything.
- Do not follow `files` to anything but HTTPS, or to the local directory of a local registry.

A lookup only tells a registry the first two digits of a hash. A download tells the host of the
file which one it is.

## When sf1 ends

Everything needed to continue is public: the index is CC0, the records are in this repository, and
the files are named by their hashes. Somebody else can publish the same files at another address.
Users add it, and old songs play without a change. No name has to be handed over for that.

## Learned from others

- **Deno** started with imports from any URL, because a central registry had been
  [one of the regrets about Node](https://halyph.github.io/wiki/Lang-JS/talks/2018_10-things-i-regret-about-nodejs).
  It [turned back in 2024](https://deno.com/blog/http-imports): hosts were unreliable, and the same
  library came from several addresses. `jsr:` names replaced addresses. So: **names in the content,
  addresses in the settings.**
- **But `jsr:` has one registry.** `JSR_URL` replaces it as a whole. A
  [request for several](https://github.com/denoland/deno/issues/23594) has been open since 2024. In
  October 2026 [Deno joined Cloudflare](https://deno.com/blog/cloudflare): the runtime gets updates
  for one more year, and JSR moves to its infrastructure. So: **a list from the beginning, and no
  operator in the format.**
- **Import maps** let whoever runs the program decide what a name means. Here, that is the list of
  registries and the [remembered substitutes](reference.md#when-it-is-missing).
- **Homebrew** lets everybody publish a [tap](https://docs.brew.sh/Taps) in a Git repository, but
  since 6.0 (June 2026) [other taps need explicit trust](https://docs.brew.sh/Tap-Trust), among other
  reasons because of name collisions. A plain name always means the official one. So: **open to
  everybody, added by the user only.**
- **CocoaPods** stopped accepting pods on
  [December 2, 2026](https://blog.cocoapods.org/CocoaPods-Specs-Repo/). Existing builds go on, because
  the index is static files on GitHub and jsDelivr, and other spec repositories are not affected.
  So: **static files that need no server.**
  With several repositories, [only the first one that has a name counts](https://blog.cocoapods.org/CocoaPods-0.34/),
  so their order changes the result. With hashes it does not.
- **npm** clients that asked two registries for one name could get
  [the package of an attacker](https://github.blog/security/supply-chain-security/avoiding-npm-substitution-attacks/).
  So: **ask several registries for hashes, never for names.**
- **Go** checks every module against a hash, so that
  [any proxy can be used without trusting it](https://go.googlesource.com/proposal/+/master/design/25530-sumdb.md).
