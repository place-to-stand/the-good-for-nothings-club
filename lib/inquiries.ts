import { ConvexHttpClient } from 'convex/browser'

import { api } from '@/convex/_generated/api'
import type { Inquiry } from '@/data/schemas'
import { captureServerException } from '@/lib/posthog-server'

/**
 * Persist an inquiry to Convex (schema in convex/schema.ts).
 * Returns false (without throwing) when the database is unavailable or
 * unconfigured - the notification email is the fallback record, and a lead
 * must never be lost to an infra failure.
 *
 * `spamReason` marks a flagged submission (lib/spam.ts).
 */
export async function saveInquiry(
  inquiry: Inquiry,
  spamReason: string | null = null
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL

  if (!url) {
    console.warn(
      'NEXT_PUBLIC_CONVEX_URL not set - inquiry not persisted, email only'
    )
    return false
  }

  try {
    const convex = new ConvexHttpClient(url)
    // Convex rejects explicit undefined values, so optional fields are
    // spread in only when present.
    await convex.mutation(api.inquiries.submit, {
      kind: inquiry.kind,
      item: inquiry.item,
      name: inquiry.name,
      email: inquiry.email,
      ...(inquiry.offering ? { offering: inquiry.offering } : {}),
      ...(inquiry.phone ? { phone: inquiry.phone } : {}),
      ...(inquiry.socials?.length ? { socials: inquiry.socials } : {}),
      ...(inquiry.portfolio ? { portfolio: inquiry.portfolio } : {}),
      ...(inquiry.references ? { references: inquiry.references } : {}),
      ...(inquiry.message ? { message: inquiry.message } : {}),
      ...(inquiry.referralSource
        ? { referralSource: inquiry.referralSource }
        : {}),
      ...(inquiry.attribution ? { attribution: inquiry.attribution } : {}),
      // Sent only when true: a false would be rejected by a Convex
      // deployment that predates the field, and absent already means no.
      ...(inquiry.mailingList ? { mailingList: true } : {}),
      ...(spamReason ? { spamReason } : {}),
    })
    return true
  } catch (error) {
    // Alert loudly: this firing usually means the deployed Convex schema
    // is behind the frontend (the July 2026 lost-application failure).
    console.error('Failed to persist inquiry:', error)
    await captureServerException(error, { context: 'saveInquiry' })
    return false
  }
}
