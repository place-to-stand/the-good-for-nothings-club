'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { GENERAL_INQUIRY, GENERAL_SUBJECTS } from '../data/contact'
import {
  events,
  formatOccurrenceDate,
  formatOccurrenceLong,
  upcomingOccurrences,
} from '../data/events'
import {
  nameSchema,
  phoneSchema,
  REFERRAL_SOURCES,
  type InquiryKind,
} from '../data/schemas'
import { services } from '../data/services'
import { captureEvent } from '../lib/analytics'
import { getAttribution } from '../lib/attribution'
import { readBotSignals } from '../lib/botSignals'
import { useFormTracking } from '../lib/form-tracking'
import HoneypotField from './HoneypotField'
import { Alert, AlertDescription, AlertTitle } from './ui/Alert'
import { Button } from './ui/Button'
import {
  checkboxClassName,
  fieldLabelClassName,
  selectClassName,
} from './ui/fieldStyles'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './ui/Form'
import { Input } from './ui/Input'
import { PhoneInput } from './ui/PhoneInput'
import { Textarea } from './ui/Textarea'

const GENERAL = 'general'

/**
 * Encode kind + item into a single select value. Event RSVPs carry a third
 * segment — the occurrence date (YYYY-MM-DD) — so every RSVP names one
 * specific date.
 */
const encode = (kind: InquiryKind, item: string, occurrenceDate?: string) =>
  occurrenceDate ? `${kind}|${item}|${occurrenceDate}` : `${kind}|${item}`

export type InquirySelection = {
  kind: InquiryKind
  item: string
  /** YYYY-MM-DD; present for event RSVPs. */
  occurrenceDate?: string
}

function decode(value: string): InquirySelection {
  if (value === GENERAL) return { kind: 'general', item: GENERAL_INQUIRY }
  const [kind, ...rest] = value.split('|')
  if (kind === 'event' && rest.length === 2) {
    return { kind, item: rest[0], occurrenceDate: rest[1] }
  }
  return { kind: kind as InquiryKind, item: rest.join('|') }
}

const MESSAGE_LABELS: Partial<Record<InquiryKind, string>> = {
  service: 'Tell us about the project',
  event: 'Anything we should know? (optional)',
  general: 'Your message',
}

const SUCCESS_COPY: Partial<Record<InquiryKind, string>> = {
  service: "Got it. We'll get back to you to talk through the project.",
  event: "Got your RSVP. We'll be in touch with the details.",
  general: "Got it. We'll get back to you soon.",
}

const contactSchema = z.object({
  regarding: z.string().min(1),
  name: nameSchema,
  email: z.string().email(),
  phone: phoneSchema,
  // '' = unanswered; mapped to undefined before submit.
  referralSource: z.string(),
  message: z.string().max(5000).optional(),
  mailingList: z.boolean(),
})

type ContactValues = z.infer<typeof contactSchema>

type InquiryFormProps = {
  /** Where the form launched from; drives the Regarding preselection. */
  defaultKind?: InquiryKind
  /** The specific service or event, when launched from its card. */
  defaultItem?: string
  /** For event RSVPs: the occurrence date (YYYY-MM-DD) being RSVP'd to. */
  defaultOccurrenceDate?: string
  submitLabel?: string
  /** Fires when the Regarding selection changes, e.g. to retitle a dialog. */
  onSelectionChange?: (selection: InquirySelection) => void
}

export default function InquiryForm({
  defaultKind = 'general',
  defaultItem,
  defaultOccurrenceDate,
  submitLabel = 'Send',
  onSelectionChange,
}: InquiryFormProps) {
  // Every RSVP targets one concrete date. The Regarding menu lists the next
  // occurrences of all events, so people can also RSVP further out.
  const occurrences =
    defaultKind === 'event' ? upcomingOccurrences(new Date(), 8) : []

  const defaultRegarding = () => {
    if (defaultKind === 'general' || !defaultItem) return GENERAL
    if (defaultKind === 'event') {
      const occurrence =
        occurrences.find(
          o => o.event.name === defaultItem && o.date === defaultOccurrenceDate
        ) ?? occurrences.find(o => o.event.name === defaultItem)
      if (occurrence) {
        return encode('event', occurrence.event.name, occurrence.date)
      }
    }
    return encode(defaultKind, defaultItem)
  }

  const form = useForm<ContactValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      regarding: defaultRegarding(),
      name: '',
      email: '',
      phone: '',
      referralSource: '',
      message: '',
      mailingList: false,
    },
  })

  const regarding = form.watch('regarding')
  const { kind } = decode(regarding)

  // Enumerated choices only - free-text fields stay out of analytics.
  useFormTracking('inquiry', form, () => {
    const values = form.getValues()
    const { kind, item, occurrenceDate } = decode(values.regarding)
    return {
      kind,
      item,
      occurrence_date: occurrenceDate,
      referral_source: values.referralSource || undefined,
      mailing_list_opt_in: values.mailingList,
    }
  })

  useEffect(() => {
    onSelectionChange?.(decode(regarding))
  }, [regarding, onSelectionChange])

  // Scope the Regarding menu to the launching surface: service dialogs
  // list services, RSVP dialogs list events, the contact page gets
  // general subject lines.
  const serviceOptions = services.map(service => (
    <option key={service.slug} value={encode('service', service.name)}>
      {service.name}
    </option>
  ))
  const eventOptions = occurrences.map(occurrence => (
    <option
      key={`${occurrence.event.slug}-${occurrence.date}`}
      value={encode('event', occurrence.event.name, occurrence.date)}
    >
      {occurrence.event.name} — {formatOccurrenceDate(occurrence.date)} ·{' '}
      {occurrence.event.time}
    </option>
  ))

  async function onSubmit(
    values: ContactValues,
    submitEvent?: React.BaseSyntheticEvent
  ) {
    const bot = readBotSignals(submitEvent)
    const { kind, item, occurrenceDate } = decode(values.regarding)
    const event = occurrenceDate
      ? events.find(e => e.name === item)
      : undefined
    const response = await fetch('/api/inquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        item,
        // The specific date being RSVP'd to, e.g. "Thu, Aug 13, 2026 · 4 PM".
        offering:
          occurrenceDate && event
            ? formatOccurrenceLong(occurrenceDate, event.time)
            : undefined,
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        message: values.message || undefined,
        referralSource: values.referralSource || undefined,
        attribution: getAttribution(),
        mailingList: values.mailingList || undefined,
        bot,
      }),
    })

    if (!response.ok) {
      form.setError('root', {
        message:
          'Something went wrong. Email us at hello@thegoodfornothings.club.',
      })
      throw new Error('Inquiry submission failed')
    }

    captureEvent('inquiry_submitted', {
      kind,
      item,
      occurrence_date: occurrenceDate,
      referral_source: values.referralSource || undefined,
      mailing_list_opt_in: values.mailingList,
    })
  }

  const { isSubmitting, isSubmitSuccessful, errors } = form.formState

  return isSubmitSuccessful ? (
    <Alert>
      <Check className='h-4 w-4' />
      <AlertTitle>Success</AlertTitle>
      <AlertDescription>
        {SUCCESS_COPY[kind] ?? SUCCESS_COPY.general}
      </AlertDescription>
    </Alert>
  ) : (
    <Form {...form}>
      <form
        onSubmit={e =>
          form
            .handleSubmit(onSubmit)(e)
            .catch(() => {})
        }
        className='space-y-4 text-left'
      >
        <HoneypotField />
        <FormField
          name='regarding'
          control={form.control}
          render={({ field }) => (
            <FormItem>
              <FormLabel className={fieldLabelClassName} htmlFor='regarding'>
                Regarding
              </FormLabel>
              <FormControl>
                <select
                  id='regarding'
                  required
                  {...field}
                  className={selectClassName}
                >
                  {defaultKind === 'general' && (
                    <>
                      <option value={GENERAL}>{GENERAL_INQUIRY}</option>
                      {GENERAL_SUBJECTS.map(subject => (
                        <option
                          key={subject}
                          value={encode('general', subject)}
                        >
                          {subject}
                        </option>
                      ))}
                    </>
                  )}
                  {defaultKind === 'service' && serviceOptions}
                  {defaultKind === 'event' && eventOptions}
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className='grid gap-4 sm:grid-cols-2'>
          <FormField
            name='name'
            control={form.control}
            render={({ field }) => (
              <FormItem>
                <FormLabel className={fieldLabelClassName} htmlFor='name'>
                  Name
                </FormLabel>
                <FormControl>
                  <Input
                    type='text'
                    id='name'
                    required
                    maxLength={256}
                    autoComplete='name'
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name='phone'
            control={form.control}
            render={({ field }) => (
              <FormItem>
                <FormLabel className={fieldLabelClassName} htmlFor='phone'>
                  Phone Number (optional)
                </FormLabel>
                <FormControl>
                  <PhoneInput id='phone' maxLength={25} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name='email'
            control={form.control}
            render={({ field }) => (
              <FormItem className='sm:col-span-2'>
                <FormLabel className={fieldLabelClassName} htmlFor='email'>
                  Email Address
                </FormLabel>
                <FormControl>
                  <Input
                    type='email'
                    id='email'
                    required
                    maxLength={256}
                    autoComplete='email'
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          name='referralSource'
          control={form.control}
          render={({ field }) => (
            <FormItem>
              <FormLabel
                className={fieldLabelClassName}
                htmlFor='referralSource'
              >
                How&apos;d you hear about us? (optional)
              </FormLabel>
              <FormControl>
                <select
                  id='referralSource'
                  {...field}
                  className={selectClassName}
                >
                  <option value=''>Select one</option>
                  {REFERRAL_SOURCES.map(source => (
                    <option key={source} value={source}>
                      {source}
                    </option>
                  ))}
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name='message'
          control={form.control}
          render={({ field }) => (
            <FormItem>
              <FormLabel className={fieldLabelClassName} htmlFor='message'>
                {MESSAGE_LABELS[kind] ?? MESSAGE_LABELS.general}
              </FormLabel>
              <FormControl>
                <Textarea id='message' maxLength={4096} rows={5} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name='mailingList'
          control={form.control}
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <label className='flex cursor-pointer items-center gap-2 pt-1 font-sans text-sm'>
                  <input
                    type='checkbox'
                    name={field.name}
                    checked={field.value}
                    onChange={event => field.onChange(event.target.checked)}
                    className={checkboxClassName}
                  />
                  Sign me up for the mailing list
                </label>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {errors.root && (
          <p className='text-destructive font-sans text-sm font-medium'>
            {errors.root.message}
          </p>
        )}
        <Button type='submit' disabled={isSubmitting} className='mt-3'>
          {isSubmitting && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
          {submitLabel}
        </Button>
      </form>
    </Form>
  )
}
