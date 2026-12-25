import { GENERAL_INQUIRY, GENERAL_SUBJECTS } from '../data/contact'
import {
  events,
  formatOccurrenceLong,
  specialEvents,
  upcomingOccurrences,
} from '../data/events'
import { facilities, storefrontCopy } from '../data/facilities'
import { membershipTiers } from '../data/membership'
import type { Inquiry } from '../data/schemas'
import { services } from '../data/services'

const names = (list: readonly { name: string }[]) => list.map(x => x.name)

const facilityNames = [...names(facilities), storefrontCopy.name]

const ITEMS: Record<Inquiry['kind'], readonly string[]> = {
  membership: names(membershipTiers),
  facility: facilityNames,
  service: names(services),
  event: [...names(events), ...names(specialEvents)],
  general: [GENERAL_INQUIRY, ...GENERAL_SUBJECTS],
}

const DAY = 24 * 60 * 60 * 1000

/** Every RSVP date the form could offer; a day early to cover time zones. */
function occurrenceLabels(item: string): string[] {
  return upcomingOccurrences(new Date(Date.now() - DAY), 9)
    .filter(({ event }) => event.name === item)
    .map(({ event, date }) => formatOccurrenceLong(date, event.time))
}

/**
 * `item` and `offering` arrive as free text, but the site's menus only offer
 * a fixed set. Returns each one only when it is a real menu choice, so it is
 * safe to repeat in an email to whatever address was submitted.
 */
export function knownChoices({
  kind,
  item,
  offering,
}: Pick<Inquiry, 'kind' | 'item' | 'offering'>): {
  item?: string
  offering?: string
} {
  if (!ITEMS[kind].includes(item)) return {}
  const offerings = kind === 'event' ? occurrenceLabels(item) : facilityNames
  return {
    item,
    offering: offering && offerings.includes(offering) ? offering : undefined,
  }
}
