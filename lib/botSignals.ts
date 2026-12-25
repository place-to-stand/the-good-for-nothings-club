import type { BaseSyntheticEvent } from 'react'

import type { BotSignals } from './spam'

/** Name of the hidden trap input (components/HoneypotField.tsx). */
export const HONEYPOT_NAME = 'gfnc_ref'

/**
 * Spam signals for /api/inquiry, read from the submit event. `timeStamp` is
 * milliseconds since the page loaded, so a bot that loads the page and sends
 * at once shows up as too fast; a person who arrived from another page of the
 * site only looks slower, which is the safe way to be wrong.
 */
export function readBotSignals(event?: BaseSyntheticEvent): BotSignals {
  const form =
    event?.target instanceof HTMLFormElement ? event.target : undefined
  const trap = form?.elements.namedItem(HONEYPOT_NAME)
  return {
    honeypot: trap instanceof HTMLInputElement && trap.value !== '',
    elapsedMs:
      typeof event?.timeStamp === 'number' ? Math.round(event.timeStamp) : null,
  }
}
