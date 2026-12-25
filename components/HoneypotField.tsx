import { HONEYPOT_NAME } from '../lib/botSignals'

/**
 * Trap for form-filling bots: visually hidden and out of the tab order.
 * Screen readers still reach it, so its label tells people to leave it empty.
 */
export default function HoneypotField() {
  return (
    <div className='sr-only'>
      <label>
        Leave this field empty
        <input
          name={HONEYPOT_NAME}
          type='text'
          tabIndex={-1}
          autoComplete='off'
          defaultValue=''
        />
      </label>
    </div>
  )
}
