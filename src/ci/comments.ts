import { type FontRecord, type RelatedFonts, shortName } from "../records.ts"

/**
 * Messages can quote a submission. In a code block nothing of it becomes a
 * link, a mention or HTML, as long as it cannot end the block.
 */
const quote = (message: string) =>
  `\`\`\`text\n${message.replace(/`/g, "'").replace(/[^\P{C}\n]/gu, " ")}\n\`\`\``

export const commentOnRejected = (message: string) =>
  `This SoundFont was not accepted:

${quote(message)}

You can correct it and run \`pnpm sf1\` again.`

export const commentOnReview = (
  message: string,
  pullRequest: number,
  commit: string,
) => `A maintainer has to look at this SoundFont:

${quote(message)}

To accept this commit, a maintainer runs:

\`\`\`sh
gh workflow run accept.yml -f pull_request=${pullRequest} -f commit=${commit}
\`\`\``

export function commentOnAccepted(record: FontRecord, related: RelatedFonts) {
  const fonts = related.map(
    (r) => `- \`${r.font}\` (${Math.round(r.sharedSamples * 100)}%)`,
  )
  return `Published as \`${shortName(record)}\`, with ${record.instruments.length} instruments:
https://www.npmjs.com/package/${record.package}/v/${record.packageVersion}
${
  fonts.length === 0
    ? ""
    : `\nSome samples are also in these SoundFonts:\n\n${fonts.join("\n")}\n`
}`
}
