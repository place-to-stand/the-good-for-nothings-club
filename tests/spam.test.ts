import { describe, expect, it } from 'vitest'

import { inquirySchema, nameSchema } from '@/data/schemas'
import { events, formatOccurrenceLong, upcomingOccurrences } from '@/data/events'
import { confirmationEmail } from '@/lib/emailTemplates'
import { containsLink, extractLinks } from '@/lib/links'
import { detectSpam, MIN_FILL_MS, parseBotSignals } from '@/lib/spam'

/** Made-up, but shaped like a real application. */
const APPLICATION = {
  kind: 'membership' as const,
  item: 'Member',
  offering: 'Permanent desk',
  name: 'Robin Example',
  email: 'robin@example.com',
  phone: '(512) 555-0100',
  socials: ['https://www.instagram.com/robin.example', '@robinmakes'],
  portfolio: 'https://robinexample.com',
  references: 'Yes' as const,
  message:
    "I'm a printmaker and photographer. I won first place at a local zine fair last year and want a desk near other people who make things. Congratulations on the new clubhouse! You can reach me at robin@robinexample.com.",
  mailingList: true,
}
const PERSON = { honeypot: false, elapsedMs: 90_000 }

describe('names', () => {
  it.each([
    'Robin Example',
    'J.R. Smith',
    'Dr.Smith',
    'Mary-Jane O’Neil',
    'Anna.Ly',
    'José Núñez',
    'Robin and/or Sam',
    '李小龙',
  ])('accepts %s', name => {
    expect(nameSchema.safeParse(name).success).toBe(true)
  })

  it.each([
    'https://share.google/abc123',
    'Winner HTTP://EXAMPLE.TEST/x',
    'www.example.test',
    'share.google/abc123',
    'bit.ly/abc',
    'prizes.com',
    'You won prizes.com now',
  ])('rejects %s with a clear message', name => {
    const parsed = inquirySchema.safeParse({ ...APPLICATION, name })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0].message).toBe(
      'Enter just your name, without a link or web address.'
    )
  })
})

describe('extractLinks', () => {
  it('reduces spellings of one link to the same value', () => {
    expect(
      extractLinks('https://www.Example.com/a/?x=1, http://example.com/a.')
    ).toEqual(['example.com/a', 'example.com/a'])
  })
  it('ignores email addresses', () => {
    expect(containsLink('write to robin@example.com')).toBe(false)
  })
})

describe('detectSpam', () => {
  it('passes a real application with portfolio and social links', () => {
    expect(inquirySchema.safeParse(APPLICATION).success).toBe(true)
    expect(detectSpam(APPLICATION, PERSON)).toBeNull()
    expect(detectSpam(APPLICATION, null)).toBeNull()
  })

  it('passes a portfolio link or a social link alone', () => {
    const plain = { ...APPLICATION, socials: undefined, portfolio: undefined }
    expect(
      detectSpam({ ...plain, portfolio: APPLICATION.portfolio }, PERSON)
    ).toBeNull()
    expect(
      detectSpam({ ...plain, socials: APPLICATION.socials }, PERSON)
    ).toBeNull()
  })

  it('flags the hidden field', () => {
    expect(detectSpam(APPLICATION, { ...PERSON, honeypot: true })).toBe(
      'honeypot'
    )
  })

  it('flags anything sent under three seconds', () => {
    const after = (elapsedMs: number | null) =>
      detectSpam(APPLICATION, { honeypot: false, elapsedMs })
    expect(after(MIN_FILL_MS - 1)).toBe('too_fast')
    expect(after(MIN_FILL_MS)).toBeNull()
    expect(after(null)).toBeNull()
  })

  it.each([
    'Congratulations! You have won a $1,000 gift card.',
    'You’ve just won! Open the link.',
    'You are our lucky winner',
    'Claim your free prize today',
    'Your cash prize is waiting',
    'You have been selected to receive a reward',
  ])('flags a prize message with a link: %s', message => {
    expect(detectSpam({ ...APPLICATION, message }, PERSON)).toBe(
      'prize_message'
    )
    expect(
      detectSpam(
        {
          ...APPLICATION,
          socials: undefined,
          portfolio: undefined,
          message: `${message} share.google/abc`,
        },
        PERSON
      )
    ).toBe('prize_message')
  })

  it('leaves prize wording without any link alone', () => {
    expect(
      detectSpam(
        {
          name: 'Robin',
          item: 'Friend',
          message: "You've won me over, I'd love to join.",
        },
        PERSON
      )
    ).toBeNull()
  })

  it.each([
    'My short film won a prize at a festival.',
    'I was selected for a residency and need a studio.',
    'We run giveaways and raffles for local bands.',
    'If you won’t have space until spring, that is fine.',
    'Congratulations on the award, you all deserve it.',
  ])('passes real wording next to links: %s', message => {
    expect(detectSpam({ ...APPLICATION, message }, PERSON)).toBeNull()
  })

  it('flags the same link in three fields, but not two', () => {
    const twice = {
      ...APPLICATION,
      socials: ['instagram.com/robin.example'],
      portfolio: 'https://www.instagram.com/robin.example/',
    }
    expect(detectSpam(twice, PERSON)).toBeNull()
    expect(
      detectSpam(
        { ...twice, message: 'See https://instagram.com/robin.example' },
        PERSON
      )
    ).toBe('repeated_link')
  })
})

describe('parseBotSignals', () => {
  it('drops anything malformed', () => {
    expect(parseBotSignals(PERSON)).toEqual(PERSON)
    for (const bad of [undefined, null, 'x', { honeypot: 'no' }]) {
      expect(parseBotSignals(bad)).toBeNull()
    }
  })
})

describe('confirmationEmail', () => {
  const LINK = 'https://share.google/abc'

  it('repeats nothing that was typed in', () => {
    const { subject, html, text } = confirmationEmail({
      ...APPLICATION,
      name: `Zelda ${LINK}`,
      item: `Prize ${LINK}`,
      offering: `Claim ${LINK}`,
      message: LINK,
    })
    for (const part of [subject, html, text]) {
      expect(part).not.toMatch(/share\.google|Zelda|Prize|Claim/)
    }
  })

  it('drops an unknown offering but keeps the known item', () => {
    const { html, text } = confirmationEmail({ ...APPLICATION, offering: LINK })
    expect(text).toContain('Regarding: Member')
    expect(html + text).not.toContain('share.google')
  })

  it("still names the site's own choices, including the RSVP date", () => {
    expect(confirmationEmail(APPLICATION).text).toContain(
      'Details: Permanent desk'
    )
    const next = upcomingOccurrences(new Date(), 8).findLast(
      o => o.event.name === events[0].name
    )!
    const offering = formatOccurrenceLong(next.date, next.event.time)
    const { text } = confirmationEmail({
      ...APPLICATION,
      kind: 'event',
      item: next.event.name,
      offering,
    })
    expect(text).toContain(`Details: ${offering}`)
  })
})
