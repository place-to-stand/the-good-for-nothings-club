import { expect, it } from 'vitest'

import { isUntouchedLinkName } from '@/lib/scamCleanup'

const SCAM = { name: 'https://share.google/abc' }

it('matches an untouched submission with a link as the name', () => {
  expect(isUntouchedLinkName(SCAM)).toBe(true)
  expect(isUntouchedLinkName({ ...SCAM, status: 'new' })).toBe(true)
})

it.each([
  { name: 'Robin Example' },
  { ...SCAM, status: 'replied' },
  { ...SCAM, notes: 'spoke on the phone' },
  { ...SCAM, manual: true },
  { ...SCAM, statusHistory: [{ status: 'new', at: 1 }] },
  { ...SCAM, followUpAt: 1 },
  { ...SCAM, tourAt: 1 },
])('keeps %o', row => {
  expect(isUntouchedLinkName(row)).toBe(false)
})
