import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  save: vi.fn(),
  subscribe: vi.fn(),
  checkBotId: vi.fn(),
}))
vi.mock('botid/server', () => ({ checkBotId: mocks.checkBotId }))
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: mocks.send }
  },
}))
vi.mock('@/lib/inquiries', () => ({ saveInquiry: mocks.save }))
vi.mock('@/lib/newsletter', () => ({ addToMailingList: mocks.subscribe }))
vi.mock('@/lib/posthog-server', () => ({ captureServerException: vi.fn() }))

import { POST } from '@/app/api/inquiry/route'

const BODY = {
  kind: 'membership',
  item: 'Associate',
  name: 'Robin Example',
  email: 'robin@example.com',
  socials: ['https://instagram.com/robin.example'],
  portfolio: 'https://robinexample.com',
  message: 'I shoot film and would like to use the photo studio.',
  mailingList: true,
  bot: { honeypot: false, elapsedMs: 60_000 },
}

const post = (overrides: object = {}) =>
  POST(
    new Request('http://localhost/api/inquiry', {
      method: 'POST',
      body: JSON.stringify({ ...BODY, ...overrides }),
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  mocks.send.mockResolvedValue({ error: null })
  mocks.subscribe.mockResolvedValue({ error: null })
  mocks.save.mockResolvedValue(true)
  mocks.checkBotId.mockResolvedValue({ isBot: false })
})

describe('POST /api/inquiry', () => {
  it('saves, subscribes and emails for a real application', async () => {
    const response = await post()
    expect(await response.json()).toEqual({ success: true })
    expect(mocks.save).toHaveBeenCalledWith(
      expect.not.objectContaining({ bot: expect.anything() }),
      null
    )
    expect(mocks.subscribe).toHaveBeenCalledOnce()
    expect(mocks.send).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['membership', 'honeypot', { bot: { honeypot: true, elapsedMs: 60_000 } }],
    ['general', 'too_fast', { bot: { honeypot: false, elapsedMs: 200 } }],
    ['general', 'prize_message', { message: 'You won! Claim your prize.' }],
  ])('saves flagged %s spam (%s) silently', async (kind, reason, extra) => {
    const response = await post({ kind, ...extra })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ kind }),
      reason
    )
    expect(mocks.subscribe).not.toHaveBeenCalled()
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('reports an error when a flagged submission could not be saved', async () => {
    mocks.save.mockResolvedValue(false)
    const response = await post({ bot: { honeypot: true, elapsedMs: null } })
    expect(response.status).toBe(500)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('rejects a link as the name', async () => {
    const response = await post({ name: 'https://share.google/abc' })
    expect(response.status).toBe(400)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('keeps BotID on its free level', async () => {
    await post()
    expect(mocks.checkBotId).toHaveBeenCalledWith()
  })
})
