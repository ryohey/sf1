export interface Patch {
  name: string
  bank: number
  program: number
  isDrum: boolean
}

export function slugify(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

const patchSlug = ({ bank, program, isDrum }: Patch) =>
  isDrum ? `drum-${bank}-${program}` : `${bank}-${program}`

/**
 * Gives every preset an id that is unique in its SoundFont. Every preset whose
 * name is shared gets its bank and program, so an id does not depend on order.
 */
export function assignSlugs(patches: readonly Patch[]): string[] {
  const slugs = patches.map((p) => slugify(p.name))
  const result = slugs.map((slug, i) => {
    const patch = patchSlug(patches[i] as Patch)
    if (slug === "") {
      return `preset-${patch}`
    }
    return slugs.indexOf(slug) === slugs.lastIndexOf(slug)
      ? slug
      : `${slug}-${patch}`
  })
  const duplicate = result.find((slug, i) => result.indexOf(slug) !== i)
  if (duplicate !== undefined) {
    throw new Error(`Two presets would both get the id "${duplicate}"`)
  }
  return result
}
