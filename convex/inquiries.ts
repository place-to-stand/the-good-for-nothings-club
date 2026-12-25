import { v } from 'convex/values'

import { isUntouchedLinkName } from '../lib/scamCleanup'

// Trigger-aware builders so inserts/deletes keep the count aggregate in sync.
import { internalMutation, mutation } from './aggregates'
import { inquiryAttributionValidator } from './schema'

/**
 * Insert one inquiry. Public by design: called server-side from
 * app/api/inquiry/route.ts, which owns validation (zod) and the
 * notification email. Convex re-checks the shape via these validators.
 */
export const submit = mutation({
  args: {
    kind: v.union(
      v.literal('facility'),
      v.literal('service'),
      v.literal('membership'),
      v.literal('event'),
      v.literal('general')
    ),
    item: v.string(),
    offering: v.optional(v.string()),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    socials: v.optional(v.array(v.string())),
    portfolio: v.optional(v.string()),
    references: v.optional(v.union(v.literal('Yes'), v.literal('No'))),
    message: v.optional(v.string()),
    // Plain string (not a literal union) so option copy can evolve
    // without invalidating stored rows. Bounded by zod at the API edge.
    referralSource: v.optional(v.string()),
    attribution: v.optional(inquiryAttributionValidator),
    mailingList: v.optional(v.boolean()),
    spamReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert('inquiries', args)
  },
})

/**
 * CLI-only cleanup for test submissions (no UI path deletes inquiries):
 *   npx convex run inquiries:remove '{"id":"<_id>"}' [--prod]
 * Trigger-aware, so the admin count aggregate stays in sync — never
 * delete rows from the dashboard.
 */
export const remove = internalMutation({
  args: { id: v.id('inquiries') },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id)
  },
})

/**
 * CLI-only cleanup of the scam applications that began on 2026-12-24, before
 * the spam checks existed. Matches only untouched website submissions received
 * since `since` whose NAME holds a link, which no real applicant has. Rows an
 * admin has moved, noted, dated or added by hand are never matched.
 *
 * Previews by default; deletes only with "confirm":true:
 *   npx convex run inquiries:removeLinkNameSpam '{}' --prod
 *   npx convex run inquiries:removeLinkNameSpam '{"confirm":true}' --prod
 */
export const removeLinkNameSpam = internalMutation({
  args: {
    confirm: v.optional(v.boolean()),
    /** Ms epoch; defaults to 2026-12-23 UTC, a day early for time zones. */
    since: v.optional(v.number()),
  },
  handler: async (ctx, { confirm = false, since = Date.UTC(2026, 11, 23) }) => {
    const recent = await ctx.db
      .query('inquiries')
      .withIndex('by_creation_time', q => q.gte('_creationTime', since))
      .collect()
    const matches = recent.filter(isUntouchedLinkName)
    if (confirm) {
      for (const row of matches) await ctx.db.delete(row._id)
    }
    return {
      deleted: confirm ? matches.length : 0,
      matched: matches.length,
      receivedSince: recent.length,
      rows: matches.map(row => ({
        id: row._id,
        received: new Date(row._creationTime).toISOString(),
        name: row.name,
        email: row.email,
      })),
    }
  },
})
