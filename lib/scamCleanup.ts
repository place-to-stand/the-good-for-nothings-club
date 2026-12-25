import { containsLink } from './links'

/**
 * True for a website submission whose NAME holds a link and that no admin has
 * touched. Decides what convex/inquiries.ts removeLinkNameSpam deletes, so
 * any sign of a person's attention keeps the row.
 */
export function isUntouchedLinkName(row: {
  name: string
  status?: string
  manual?: boolean
  notes?: string
  statusHistory?: unknown[]
  followUpAt?: number
  tourAt?: number
}): boolean {
  return (
    containsLink(row.name) &&
    (row.status ?? 'new') === 'new' &&
    !row.manual &&
    !row.notes &&
    !row.statusHistory?.length &&
    row.followUpAt === undefined &&
    row.tourAt === undefined
  )
}
