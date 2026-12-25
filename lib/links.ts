/**
 * Finding links in free text. Kept free of imports: the public forms, the
 * API route and the Convex functions all use it.
 */

/**
 * Endings that count as a web address with nothing else around them
 * ("prizes.com"). Short endings that are also names (.co, .me, .ly) are left
 * out, so "Anna.Ly" passes; with a path ("bit.ly/x") any ending counts.
 */
const BARE_ENDINGS =
  'com|net|org|info|biz|io|app|dev|xyz|shop|store|site|online|website|club|top|link|live|google|ru|cn|uk'

const LINK_PATTERN = new RegExp(
  [
    String.raw`\b(?:https?|ftp):\/\/[^\s<>"']+`,
    String.raw`\bwww\.[^\s<>"']+`,
    // share.google/abc
    String.raw`\b[a-z0-9-]{2,}(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"']+`,
    // prizes.com
    String.raw`\b[a-z0-9-]{2,}(?:\.[a-z0-9-]+)*\.(?:${BARE_ENDINGS})\b`,
  ].join('|'),
  'gi'
)

/** An email address isn't a link, though its domain looks like one. */
const EMAIL_PATTERN = /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/gi

/**
 * Every link in the text, reduced to a comparable form: no protocol, "www.",
 * query, trailing slash or punctuation, and lowercased.
 */
export function extractLinks(text: string): string[] {
  const matches =
    text.normalize('NFKC').replace(EMAIL_PATTERN, ' ').match(LINK_PATTERN) ?? []
  return matches
    .map(link =>
      link
        .toLowerCase()
        .replace(/^(?:https?|ftp):\/\//, '')
        .replace(/^www\./, '')
        .replace(/[?#].*$/, '')
        .replace(/[/.,;:!)\]]+$/, '')
    )
    .filter(Boolean)
}

export function containsLink(text: string): boolean {
  return extractLinks(text).length > 0
}
