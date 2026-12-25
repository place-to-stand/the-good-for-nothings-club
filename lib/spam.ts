import { z } from 'zod'

import type { Inquiry } from '../data/schemas'
import { extractLinks } from './links'

/**
 * Spam checks for the membership and inquiry forms.
 *
 * A flagged submission is still saved and still listed in /admin, with a Spam
 * mark, and the sender sees the normal success message. It sends no emails,
 * joins no mailing list, and stays out of the new count.
 *
 * Checks, first match wins:
 *
 *   honeypot       a hidden field no person sees was filled in
 *   too_fast       sent less than three seconds after the page loaded
 *   prize_message  tells us we've won something, and comes with a link
 *   repeated_link  the same link given in three or more fields. Two is normal:
 *                  people give their Instagram as both social and portfolio.
 */
type SpamReason = 'honeypot' | 'too_fast' | 'prize_message' | 'repeated_link'

const SPAM_REASON_LABELS: Record<SpamReason, string> = {
  honeypot: 'Filled in a hidden field',
  too_fast: 'Sent within seconds of opening the page',
  prize_message: 'Prize message with a link',
  repeated_link: 'Same link in three or more fields',
}

/** Stored reasons are plain strings, so an unknown one falls back to itself. */
export function spamReasonLabel(reason: string): string {
  return SPAM_REASON_LABELS[reason as SpamReason] ?? reason
}

/** Faster than this from page load to send is not a person typing. */
export const MIN_FILL_MS = 3000

/** The same link in this many fields counts as spam. */
const REPEATED_LINK_FIELDS = 3

/** What the browser saw, sent along with a submission (lib/botSignals.ts). */
const botSignalsSchema = z.object({
  /** True when the hidden trap field held any text. */
  honeypot: z.boolean(),
  /** Milliseconds from the page loading to Send; null when unknown. */
  elapsedMs: z.number().nonnegative().nullable(),
})
export type BotSignals = z.infer<typeof botSignalsSchema>

/**
 * Missing or malformed signals never block anyone: the submission is then
 * judged on its wording alone (e.g. a tab opened before a deploy).
 */
export function parseBotSignals(value: unknown): BotSignals | null {
  const parsed = botSignalsSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/**
 * Wording that tells the READER they won something. Applicants talk about
 * their own prizes ("I won first place", "award-winning zine") and
 * congratulate the club, so every pattern needs a "you" or "your", or a phrase
 * only prize scams use.
 */
const PRIZE_SIGNALS: RegExp[] = [
  /\byou(?:'ve| have)?(?: just| already| recently)? won\b(?!'t)/,
  /\byou(?:'re| are)(?: (?:the|a|an|our|one of|today's|this week's|lucky|latest|grand|prize))* winners?\b/,
  /\b(?:claim|collect|redeem|receive|get|pick up) your (?:[a-z0-9$,.-]+ ){0,3}(?:prize|reward|winnings|gift|bonus|jackpot|cash|iphone)\b/,
  /\byour (?:[a-z0-9$,.-]+ ){0,3}(?:prize|winnings|jackpot)\b[^.\n]{0,30}\b(?:is|are|awaits?|waiting|ready|expires?)\b/,
  /\byou(?:'ve| have)? (?:been )?(?:selected|chosen|picked)\b[^.\n]{0,40}\b(?:win|winner|prize|reward|gift card|giveaway|jackpot)\b/,
  /\bcongratulations?\b[^\n]{0,60}\b(?:your|you)\b[^.\n]{0,40}\b(?:prize|winner|reward|jackpot|gift card)\b/,
  /\b(?:lottery|sweepstakes?|prize) (?:winner|notification|claim)\b/,
  /\blucky winner\b/,
]

function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[ \t\r\f\v]+/g, ' ')
}

/**
 * The fields someone types into. `item` and `offering` are menu choices on the
 * site, but a bot can post anything there.
 */
type SpamCheckInput = Pick<
  Inquiry,
  'name' | 'item' | 'offering' | 'socials' | 'portfolio' | 'message'
>

/** One string per form field; the social links count as a single field. */
function fieldTexts(input: SpamCheckInput): string[] {
  return [
    input.name,
    input.item,
    input.offering,
    input.socials?.join('\n'),
    input.portfolio,
    input.message,
  ].filter((text): text is string => Boolean(text))
}

/** The reason to store on a new submission, or null when it looks real. */
export function detectSpam(
  input: SpamCheckInput,
  bot: BotSignals | null
): SpamReason | null {
  if (bot?.honeypot) return 'honeypot'
  if (bot && bot.elapsedMs !== null && bot.elapsedMs < MIN_FILL_MS) {
    return 'too_fast'
  }

  const texts = fieldTexts(input)
  const links = texts.map(text => new Set(extractLinks(text)))
  if (!links.some(found => found.size > 0)) return null

  const wording = normalize(texts.join('\n'))
  if (PRIZE_SIGNALS.some(pattern => pattern.test(wording))) {
    return 'prize_message'
  }

  const fieldCounts = new Map<string, number>()
  for (const link of links.flatMap(found => [...found])) {
    const count = (fieldCounts.get(link) ?? 0) + 1
    if (count >= REPEATED_LINK_FIELDS) return 'repeated_link'
    fieldCounts.set(link, count)
  }
  return null
}
