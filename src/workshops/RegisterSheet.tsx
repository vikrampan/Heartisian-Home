import { useEffect, useRef, useState, type ReactNode } from 'react'
import { checkRegistration, type RegistrationForm } from '../../api/_lib/validate.js'
import { useDialog } from '../site/hooks/useDialog'
import { openCheckout, type Order } from './checkout'
import { ApiError, BACKGROUNDS, EXPERIENCE, dateRange, feeLabel, navigate, post, rupees, type Workshop } from './lib'
import { Icon, PRIMARY, Spinner } from './ui'

// Registration in three short steps, in a sheet over the workshop page (from the bottom on phones, the side on larger
// screens). For a paid workshop, Razorpay's checkout opens straight from the last step. What has been typed is kept
// for this browser tab, so closing the sheet by mistake loses nothing.

type Form = Omit<RegistrationForm, 'slug'>

const EMPTY: Form = {
  name: '',
  email: '',
  phone: '',
  city: '',
  background: '',
  background_other: '',
  experience: '',
  organisation: '',
  motivation: '',
  heard_from: '',
  needs_stay: false,
  food_needs: '',
  emergency_name: '',
  emergency_phone: '',
  age_confirmed: false,
  rules_agreed: false,
  safety_agreed: false,
  photo_consent: false,
  website: '',
}

const STEPS: { label: string; fields: (keyof Form)[] }[] = [
  { label: 'Your details', fields: ['name', 'email', 'phone', 'city'] },
  { label: 'About you', fields: ['background', 'background_other', 'experience', 'organisation', 'motivation', 'heard_from', 'needs_stay', 'food_needs'] },
  { label: 'Confirm', fields: ['emergency_name', 'emergency_phone', 'age_confirmed', 'rules_agreed', 'safety_agreed', 'photo_consent'] },
]
const LAST = STEPS.length - 1

const HEARD = ['A friend or colleague', 'Instagram', 'WhatsApp', 'At Kanha Shanti Vanam', 'A web search', 'Other']

function load(slug: string): Form {
  try {
    const saved = sessionStorage.getItem(`register:${slug}`)
    return saved ? { ...EMPTY, ...(JSON.parse(saved) as Partial<Form>) } : EMPTY
  } catch {
    return EMPTY
  }
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Phase = 'form' | 'opening' | 'paying' | 'confirming'

export default function RegisterSheet({ workshop: w, open, onClose }: { workshop: Workshop; open: boolean; onClose: () => void }) {
  const [form, setForm] = useState<Form>(() => load(w.slug))
  const [step, setStep] = useState(0)
  const [direction, setDirection] = useState<'next' | 'back'>('next')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [phase, setPhase] = useState<Phase>('form')
  const paid = useRef(false)
  const ref = useDialog(open, onClose)
  const body = useRef<HTMLFormElement>(null)

  const full = w.seats_left === 0
  const payOnline = !!w.fee_inr && !!w.pay_online && !w.interest_only && !full

  useEffect(() => {
    try {
      sessionStorage.setItem(`register:${w.slug}`, JSON.stringify(form))
    } catch {
      // private browsing: the form still works, it just isn't kept
    }
  }, [form, w.slug])

  // each step starts at the top, with the cursor in its first empty field (not on phones: the keyboard would jump up)
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
    if (!open || window.matchMedia('(pointer: coarse)').matches) return
    const t = setTimeout(() => {
      const fields = body.current?.querySelectorAll<HTMLInputElement>('input[type=text]:not([name=website]), input[type=email], input[type=tel]')
      const first = [...(fields ?? [])].find((f) => !f.value) ?? fields?.[0]
      first?.focus({ preventScroll: true })
    }, 450)
    return () => clearTimeout(t)
  }, [step, open])

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => {
      const { [key]: _gone, ...rest } = e
      return rest
    })
  }

  // one field, when the person moves on from it (only once something is typed: an empty field is not an error yet)
  const checkField = (key: keyof Form) => {
    if (!form[key]) return
    const message = checkRegistration({ ...form, slug: w.slug }).errors[key]
    if (message) setErrors((e) => ({ ...e, [key]: message }))
  }

  const stepErrors = (i: number) => {
    const { errors: all } = checkRegistration({ ...form, slug: w.slug })
    return Object.fromEntries(Object.entries(all).filter(([k]) => STEPS[i].fields.includes(k as keyof Form)))
  }

  // after the messages render: bring the first field that needs attention into view, with a small shake
  const showProblems = () =>
    setTimeout(() => {
      const fields = [...(body.current?.querySelectorAll<HTMLElement>('[aria-invalid="true"]') ?? [])]
      fields[0]?.focus()
      if (calm()) return
      for (const f of fields) f.closest('[data-field]')?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-in-out' })
    }, 0)

  const go = (to: number) => {
    setDirection(to > step ? 'next' : 'back')
    setStep(to)
  }

  const next = () => {
    const found = stepErrors(step)
    setErrors(found)
    if (Object.keys(found).length) return showProblems()
    go(step + 1)
  }

  // Razorpay's checkout over the sheet. Paid: confirm and show the booking. Closed without paying: the place stays
  // held, the "please pay" email goes out, and the booking page offers the payment again.
  async function pay(token: string) {
    setPhase('opening')
    try {
      sessionStorage.setItem(`checkout:${token}`, '1') // the booking page should not open it a second time
    } catch {
      // private browsing
    }
    const later = async () => {
      await post('booking', { token, action: 'pay_later' }).catch(() => undefined)
      navigate(`/booking/${token}?new=1`)
    }
    try {
      const order = await post<Order>('booking', { token, action: 'pay_online' })
      await openCheckout(order, {
        paid: async (response) => {
          paid.current = true
          setPhase('confirming')
          // if this does not get through, the booking page asks Razorpay itself
          await post('booking', { token, action: 'paid_online', ...response }).catch(() => undefined)
          navigate(`/booking/${token}?new=1`)
        },
        failed: () => undefined, // Razorpay shows the reason and offers to try again
        closed: () => {
          if (!paid.current) void later()
        },
      })
      setPhase((now) => (now === 'opening' ? 'paying' : now))
    } catch {
      await later()
    }
  }

  async function submit() {
    const found = stepErrors(LAST)
    setErrors(found)
    if (Object.keys(found).length) return showProblems()
    setBusy(true)
    setProblem('')
    try {
      const result = await post<{ token?: string; duplicate?: boolean; email?: string; pay_now?: boolean }>('register', { ...form, slug: w.slug })
      sessionStorage.removeItem(`register:${w.slug}`)
      if (result.duplicate) {
        setDuplicate(result.email ?? form.email)
        return
      }
      if (result.pay_now && result.token) await pay(result.token)
      else navigate(`/booking/${result.token}?new=1`)
    } catch (e) {
      const err = e as ApiError
      setProblem(err.message)
      if (err.fields && Object.keys(err.fields).length) {
        setErrors(err.fields)
        const first = STEPS.findIndex((s) => s.fields.some((f) => err.fields[f]))
        if (first >= 0) go(first)
        showProblems()
      }
    } finally {
      setBusy(false)
    }
  }

  const submitLabel = w.interest_only ? 'Register my interest' : full ? 'Join the waitlist' : payOnline ? `Pay ${rupees(w.fee_inr)}` : w.fee_inr ? 'Reserve my place' : 'Confirm my place'

  return (
    <div className={open ? '' : 'pointer-events-none'} aria-hidden={!open}>
      <div onClick={onClose} className={`fixed inset-0 z-[69] bg-ink/55 backdrop-blur-[2px] transition-opacity duration-500 ${open ? 'opacity-100' : 'opacity-0'}`} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="register-title"
        inert={!open}
        className={`fixed inset-x-0 bottom-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] flex flex-col overflow-hidden rounded-t-[1.75rem] bg-paper shadow-[0_-30px_60px_-30px_rgb(0_0_0/0.6)] transition-transform duration-500 ease-soft sm:inset-y-0 sm:left-auto sm:right-0 sm:top-0 sm:w-full sm:max-w-[34rem] sm:rounded-none sm:shadow-[-30px_0_60px_-30px_rgb(0_0_0/0.6)] ${
          open ? 'translate-x-0 translate-y-0' : 'max-sm:translate-y-full sm:translate-x-full'
        }`}
      >
        <header className="moss px-5 pb-4 pt-2.5 text-paper sm:px-8 sm:pb-5 sm:pt-6">
          <span aria-hidden="true" className="mx-auto mb-2.5 block h-1.5 w-10 rounded-full bg-paper/25 sm:hidden" />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {/* phones: a compact header, so the form gets the room */}
              <p className="eyebrow hidden text-clay sm:block">{w.interest_only ? 'Register your interest' : full ? 'Join the waitlist' : 'Register'}</p>
              <h2 id="register-title" className="line-clamp-1 font-display text-[1.15rem] leading-snug sm:mt-1 sm:line-clamp-2 sm:text-[1.35rem]">
                {w.title}
              </h2>
              <p className="mt-0.5 text-[0.8125rem] text-paper/75 sm:mt-1 sm:text-sm">
                {dateRange(w.starts_on, w.ends_on)} · {feeLabel(w)}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-paper/10">
              <Icon name="close" className="h-6 w-6" />
            </button>
          </div>
          {!duplicate && (
            <div className="mt-3 sm:mt-4">
              <p className="flex items-baseline justify-between text-xs text-paper/65">
                <span>
                  Step {step + 1} of {STEPS.length}
                </span>
                <span key={step} className="reg-pop font-semibold text-paper">
                  {step === LAST && payOnline ? 'Confirm and pay' : STEPS[step].label}
                </span>
              </p>
              <ol className="mt-2 grid grid-cols-3 gap-1.5" aria-label="Steps">
                {STEPS.map((s, i) => (
                  <li key={s.label} aria-current={i === step ? 'step' : undefined} className="h-1.5 overflow-hidden rounded-full bg-paper/15">
                    <span className="sr-only">
                      {s.label}
                      {i < step ? ' (done)' : ''}
                    </span>
                    <span aria-hidden="true" className="block h-full rounded-full bg-clay transition-[width] duration-700 ease-soft" style={{ width: i <= step ? '100%' : '0%' }} />
                  </li>
                ))}
              </ol>
            </div>
          )}
        </header>

        {/* a real form: Enter moves to the next step */}
        <form
          id="register-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (duplicate || busy || phase !== 'form') return
            if (step < LAST) next()
            else void submit()
          }}
          ref={body}
          className="relative flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8 sm:py-7"
        >
          {duplicate ? (
            <div className="reg-rise py-10 text-center">
              <span className="reg-pop mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-tan text-terracotta">
                <Icon name="mail" className="h-7 w-7" />
              </span>
              <h3 className="mt-5 font-display text-2xl text-ink">You are already registered</h3>
              <p className="mx-auto mt-3 max-w-sm leading-relaxed text-muted">
                We have sent the link to your booking to <strong className="text-ink">{duplicate}</strong>. It has your status, your
                registration number and everything else you need.
              </p>
            </div>
          ) : (
            <>
              {/* people never see this; automated sign-ups fill it in */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={(e) => set('website', e.target.value)}
                className="absolute -left-[9999px] h-0 w-0 opacity-0"
                aria-hidden="true"
              />
              <div key={step} className={direction === 'next' ? 'reg-in-next' : 'reg-in-back'}>
                {step === 0 && <StepYou form={form} set={set} errors={errors} check={checkField} />}
                {step === 1 && <StepAbout form={form} set={set} errors={errors} check={checkField} />}
                {step === 2 && <StepConfirm form={form} set={set} errors={errors} check={checkField} w={w} payOnline={payOnline} goTo={go} />}
              </div>
              {problem && (
                <p role="alert" className="reg-rise mt-6 rounded-xl bg-terracotta/10 px-4 py-3 text-sm text-terracotta">
                  {problem}
                </p>
              )}
            </>
          )}
        </form>

        {phase !== 'form' && <Paying phase={phase} amount={w.fee_inr} />}

        <footer className="border-t border-ink/10 bg-paper px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-8 sm:pb-5 sm:pt-4">
          {duplicate ? (
            <button type="button" onClick={onClose} className={`${PRIMARY} h-12 w-full px-7 sm:ml-auto sm:flex sm:w-auto`}>
              Done
            </button>
          ) : (
            <div className="flex items-center gap-3">
              {step > 0 ? (
                <button type="button" onClick={() => go(step - 1)} disabled={busy || phase !== 'form'} className="h-12 shrink-0 rounded-full px-5 text-[0.9375rem] font-semibold text-ink transition-colors hover:bg-ink/6 disabled:opacity-50">
                  Back
                </button>
              ) : (
                <span className="hidden flex-1 items-center gap-1.5 text-xs leading-snug text-muted sm:flex">
                  <Icon name="clock" className="h-4 w-4 shrink-0" />
                  About a minute · {w.interest_only ? 'nothing to pay now' : payOnline ? 'then pay by UPI or card' : w.fee_inr ? 'nothing to pay now' : 'free'}
                </span>
              )}
              <button type="submit" form="register-form" disabled={busy || phase !== 'form'} className={`${PRIMARY} h-12 flex-1 px-7 text-base sm:ml-auto sm:flex-none`}>
                {busy ? <Spinner className="h-4 w-4" /> : step === LAST && payOnline ? <Icon name="lock" className="h-[1.1rem] w-[1.1rem]" /> : null}
                {step < LAST ? 'Continue' : busy ? 'One moment' : submitLabel}
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  )
}

// While Razorpay's window opens over the sheet, and while we confirm the payment after it closes.
function Paying({ phase, amount }: { phase: Phase; amount: number }) {
  return (
    <div role="status" className="reg-rise absolute inset-0 z-20 flex flex-col items-center justify-center bg-paper/95 px-8 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-terracotta/10 text-terracotta">
        <Spinner className="h-7 w-7" />
      </span>
      <p className="mt-5 font-display text-2xl text-ink">{phase === 'confirming' ? 'Confirming your payment' : 'Opening secure payment'}</p>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
        {phase === 'confirming'
          ? 'One moment, please keep this page open.'
          : `Your place is held while you pay ${rupees(amount)} by UPI or card, through Razorpay.`}
      </p>
    </div>
  )
}

// ---- steps ----

interface StepProps {
  form: Form
  set: <K extends keyof Form>(key: K, value: Form[K]) => void
  errors: Record<string, string>
  check: (key: keyof Form) => void
}

function StepYou({ form, set, errors, check }: StepProps) {
  const suggestion = emailSuggestion(form.email)
  return (
    <Fieldset title="Your details" intro="Where we send your booking, and how we reach you about the workshop.">
      <Text label="Full name" field="name" value={form.name} set={set} errors={errors} check={check} autoComplete="name" autoCapitalize="words" />
      <div>
        <Text label="Email" field="email" type="email" value={form.email} set={set} errors={errors} check={check} autoComplete="email" inputMode="email" placeholder="you@example.com" />
        {suggestion && (
          <button type="button" onClick={() => set('email', suggestion)} className="reg-pop mt-2 rounded-full bg-ochre-soft px-3.5 py-1.5 text-left text-sm text-[#7a5212]">
            Did you mean <strong className="font-semibold">{suggestion}</strong>?
          </button>
        )}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Text label="Phone / WhatsApp" field="phone" type="tel" value={form.phone} set={set} errors={errors} check={check} autoComplete="tel" inputMode="tel" placeholder="98765 43210" />
        <Text label="City or town" field="city" value={form.city} set={set} errors={errors} check={check} autoComplete="address-level2" placeholder="e.g. Hyderabad" />
      </div>
    </Fieldset>
  )
}

function StepAbout({ form, set, errors, check }: StepProps) {
  const [more, setMore] = useState(!!(form.organisation || form.motivation || form.heard_from || form.food_needs))
  return (
    <Fieldset title="About you" intro="A few taps, so the trainers can shape the workshop around the group.">
      <Chips label="What describes you best?" field="background" value={form.background} options={Object.entries(BACKGROUNDS)} set={set} errors={errors} />
      {form.background === 'other' && (
        <div className="reg-rise">
          <Text label="Tell us a little more" field="background_other" value={form.background_other} set={set} errors={errors} check={check} />
        </div>
      )}
      <Chips label="Your experience of building" field="experience" value={form.experience} options={Object.entries(EXPERIENCE)} set={set} errors={errors} columns={3} />
      <Segmented
        label="Would you like help arranging a stay at Kanha?"
        value={form.needs_stay}
        options={[
          [true, 'Yes, please'],
          [false, 'No, thanks'],
        ]}
        onChange={(v) => set('needs_stay', v)}
      />
      <div className="rounded-2xl bg-white/50 ring-1 ring-ink/8">
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-[0.9375rem] font-semibold text-ink">
          <span>
            Add more about you <span className="font-normal text-muted">(optional)</span>
          </span>
          <Icon name="plus" className={`h-5 w-5 shrink-0 text-terracotta transition-transform duration-300 ${more ? 'rotate-45' : ''}`} />
        </button>
        {more && (
          <div className="reg-rise space-y-5 border-t border-ink/8 px-4 pb-5 pt-4">
            <Text label="Organisation, college or firm" field="organisation" value={form.organisation} set={set} errors={errors} check={check} autoComplete="organization" />
            <Area label="Why would you like to join?" field="motivation" value={form.motivation} set={set} />
            <Text label="Allergies or food needs" field="food_needs" value={form.food_needs} set={set} errors={errors} check={check} />
            <div>
              <p className="mb-2 text-sm font-semibold text-ink">How did you hear about us?</p>
              <div className="flex flex-wrap gap-2">
                {HEARD.map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={form.heard_from === h}
                    onClick={() => set('heard_from', form.heard_from === h ? '' : h)}
                    className={`rounded-full px-3.5 py-2 text-sm transition-all active:scale-[0.97] ${
                      form.heard_from === h ? 'bg-terracotta text-white' : 'bg-white text-ink ring-1 ring-ink/15 hover:ring-ink/35'
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </Fieldset>
  )
}

function StepConfirm({ form, set, errors, check, w, payOnline, goTo }: StepProps & { w: Workshop; payOnline: boolean; goTo: (step: number) => void }) {
  const agreed = form.age_confirmed && form.rules_agreed && form.safety_agreed
  const agreeError = errors.age_confirmed || errors.rules_agreed || errors.safety_agreed
  const full = w.seats_left === 0
  const next = w.interest_only
    ? 'Nothing is charged now. You join the list, and as soon as registration opens we email you and invite you to book before anyone else.'
    : full
      ? 'The workshop is full, so you join the waitlist. If a place opens up, we email you straight away.'
      : w.fee_inr && !payOnline
        ? `We hold your place for ${w.hold_hours_effective} hours, and your booking page shows how to pay ${rupees(w.fee_inr)}.`
        : 'Your place is confirmed straight away, and we email you the details with a calendar invite.'
  return (
    <Fieldset title={payOnline ? 'Confirm and pay' : 'Confirm'} intro="Almost there.">
      <div className="flex items-center gap-4 rounded-2xl bg-white/70 p-4 ring-1 ring-ink/8">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sage text-lg font-semibold text-paper">
          {form.name.trim().charAt(0).toUpperCase() || '·'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{form.name}</p>
          <p className="truncate text-sm text-muted">
            {form.email} · {form.phone}
          </p>
        </div>
        <button type="button" onClick={() => goTo(0)} className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-terracotta hover:bg-terracotta/8">
          Edit
        </button>
      </div>

      <div className="rounded-2xl bg-white/60 p-4 ring-1 ring-ink/8 sm:p-5">
        <p className="font-semibold text-ink">Emergency contact</p>
        <p className="mt-0.5 text-sm text-muted">Someone we can call if anything happens during the workshop.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Text label="Their name" field="emergency_name" value={form.emergency_name} set={set} errors={errors} check={check} />
          <Text label="Their phone" field="emergency_phone" type="tel" value={form.emergency_phone} set={set} errors={errors} check={check} inputMode="tel" />
        </div>
      </div>

      {/* one box for what used to be three: age, the terms and campus rules, and safety */}
      <div data-field="agree">
        <label
          className={`flex cursor-pointer items-start gap-3.5 rounded-2xl border bg-white px-4 py-4 text-[0.9375rem] leading-relaxed text-ink transition-colors ${
            agreed ? 'border-terracotta ring-1 ring-terracotta' : agreeError ? 'border-terracotta' : 'border-ink/15 hover:border-ink/35'
          }`}
        >
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => {
              set('age_confirmed', e.target.checked)
              set('rules_agreed', e.target.checked)
              set('safety_agreed', e.target.checked)
            }}
            aria-invalid={agreeError ? true : undefined}
            aria-describedby={agreeError ? 'err-agree' : undefined}
            className="mt-1 h-5 w-5 shrink-0 accent-[#9f5738]"
          />
          <span>
            I am 18 or older. I agree to the{' '}
            <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-terracotta underline underline-offset-2">
              terms
            </a>{' '}
            and the{' '}
            <a href="/refund-policy" target="_blank" rel="noopener" className="font-semibold text-terracotta underline underline-offset-2">
              refund and cancellation policy
            </a>
            , and I will follow the campus rules (no alcohol, smoking or tobacco) and the trainers' safety instructions.
          </span>
        </label>
        {agreeError && (
          <p id="err-agree" className="mt-1.5 text-sm text-terracotta">
            Please tick this box to continue.
          </p>
        )}
      </div>

      <Switch checked={form.photo_consent} onChange={(v) => set('photo_consent', v)}>
        Heartisan Home may share photos of me from the workshop <span className="text-muted">(optional)</span>
      </Switch>

      {payOnline ? (
        <div className="rounded-2xl bg-moss p-5 text-paper">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-paper/80">Workshop fee</p>
            <p className="font-display text-[1.75rem] leading-none">{rupees(w.fee_inr)}</p>
          </div>
          <p className="mt-4 flex items-start gap-2.5 border-t border-paper/15 pt-4 text-sm leading-relaxed text-paper/80">
            <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
            Next, pay securely by UPI or card through Razorpay. Your place is confirmed the moment you pay, and your confirmation
            arrives by email with your registration number.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-moss p-5 text-paper">
          <p className="eyebrow text-clay">What happens next</p>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-paper/90">{next}</p>
        </div>
      )}
    </Fieldset>
  )
}

// ---- fields ----

function Fieldset({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-display text-[1.6rem] leading-tight text-ink sm:text-[1.75rem]">{title}</h3>
      <p className="mt-1.5 text-[0.9375rem] text-muted">{intro}</p>
      <div className="mt-6 space-y-5">{children}</div>
    </div>
  )
}

const errorId = (field: string) => `err-${field}`

function FieldError({ field, errors }: { field: string; errors: Record<string, string> }) {
  if (!errors[field]) return null
  return (
    <p id={errorId(field)} className="reg-rise mt-1.5 text-sm text-terracotta">
      {errors[field]}
    </p>
  )
}

const INPUT =
  'w-full rounded-xl border bg-white px-4 text-base text-ink outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-ink/30 focus:border-terracotta focus:ring-4 focus:ring-terracotta/12'

type TextField = 'name' | 'email' | 'phone' | 'city' | 'background_other' | 'organisation' | 'food_needs' | 'emergency_name' | 'emergency_phone'
const REQUIRED: TextField[] = ['name', 'email', 'phone', 'city', 'background_other', 'emergency_name', 'emergency_phone']

function Text({
  label,
  field,
  value,
  set,
  errors,
  check,
  type = 'text',
  autoComplete,
  autoCapitalize,
  inputMode,
  placeholder,
}: {
  label: string
  field: TextField
  value: string
  set: StepProps['set']
  errors: Record<string, string>
  check: StepProps['check']
  type?: string
  autoComplete?: string
  autoCapitalize?: string
  inputMode?: 'email' | 'tel'
  placeholder?: string
}) {
  // a quiet tick once a required field is filled in and passes
  const fine = REQUIRED.includes(field) && !!value.trim() && !errors[field] && !checkRegistration({ ...EMPTY, slug: '', [field]: value }).errors[field]
  return (
    <label className="block" data-field={field}>
      <span className="mb-1.5 block text-sm font-semibold text-ink">{label}</span>
      <span className="relative block">
        <input
          type={type}
          value={value}
          onChange={(e) => set(field, e.target.value)}
          onBlur={() => check(field)}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          inputMode={inputMode}
          placeholder={placeholder}
          aria-invalid={errors[field] ? true : undefined}
          aria-describedby={errors[field] ? errorId(field) : undefined}
          className={`${INPUT} h-12 pr-11 ${errors[field] ? 'border-terracotta' : 'border-ink/15'}`}
        />
        {fine && (
          <span aria-hidden="true" className="reg-pop pointer-events-none absolute right-3.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-sage text-paper">
            <Icon name="check" className="h-3 w-3" />
          </span>
        )}
      </span>
      <FieldError field={field} errors={errors} />
    </label>
  )
}

function Area({ label, field, value, set }: { label: string; field: 'motivation'; value: string; set: StepProps['set'] }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink">{label}</span>
      <textarea value={value} rows={3} onChange={(e) => set(field, e.target.value)} className={`${INPUT} border-ink/15 py-3`} />
    </label>
  )
}

function Chips({
  label,
  field,
  value,
  options,
  set,
  errors,
  columns = 2,
}: {
  label: string
  field: 'background' | 'experience'
  value: string
  options: [string, string][]
  set: StepProps['set']
  errors: Record<string, string>
  columns?: 2 | 3
}) {
  return (
    <fieldset data-field={field} aria-describedby={errors[field] ? errorId(field) : undefined}>
      <legend className="mb-2 text-sm font-semibold text-ink">{label}</legend>
      <div className={`grid gap-2.5 ${columns === 3 ? 'sm:grid-cols-3' : 'grid-cols-2'}`}>
        {options.map(([key, text]) => {
          const on = value === key
          return (
            <label
              key={key}
              className={`relative flex min-h-[3.25rem] cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[0.9375rem] leading-snug transition-all duration-200 active:scale-[0.98] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-terracotta/40 ${
                on ? 'border-terracotta bg-terracotta/8 font-semibold text-ink ring-1 ring-terracotta' : errors[field] ? 'border-terracotta/60 bg-white text-ink' : 'border-ink/15 bg-white text-ink hover:border-ink/40'
              }`}
            >
              <input type="radio" name={field} value={key} checked={on} onChange={() => set(field, key)} aria-invalid={errors[field] ? true : undefined} className="sr-only" />
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${on ? 'border-terracotta bg-terracotta text-white' : 'border-ink/25 bg-white'}`}
              >
                {on && <Icon name="check" className="reg-pop h-3 w-3" />}
              </span>
              {text}
            </label>
          )
        })}
      </div>
      <FieldError field={field} errors={errors} />
    </fieldset>
  )
}

function Segmented<T>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const index = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="mb-2 text-sm font-semibold text-ink">{label}</p>
      <div className="relative grid grid-cols-2 rounded-full bg-ink/6 p-1">
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white shadow-[0_2px_8px_-2px_rgb(0_0_0/0.18)] transition-transform duration-300 ease-soft"
          style={{ transform: `translateX(${index * 100}%)` }}
        />
        {options.map(([v, text]) => (
          <button
            key={text}
            type="button"
            role="radio"
            aria-checked={v === value}
            onClick={() => onChange(v)}
            className={`relative h-11 rounded-full text-[0.9375rem] transition-colors ${v === value ? 'font-semibold text-ink' : 'text-muted hover:text-ink'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl border border-ink/15 bg-white px-4 py-3.5 text-left text-[0.9375rem] leading-snug text-ink transition-colors hover:border-ink/35"
    >
      <span>{children}</span>
      <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300 ${checked ? 'bg-terracotta' : 'bg-ink/15'}`}>
        <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-soft ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  )
}

// ---- email typos ----

const DOMAINS = ['gmail.com', 'yahoo.com', 'yahoo.co.in', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'protonmail.com']

function distance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return d[a.length][b.length]
}

/** "meera@gmial.com" → "meera@gmail.com": a likely slip in a common email domain, or '' */
function emailSuggestion(email: string) {
  const at = email.lastIndexOf('@')
  const domain = email.slice(at + 1).trim().toLowerCase()
  if (at < 1 || domain.length < 5 || DOMAINS.includes(domain)) return ''
  const [best, far] = DOMAINS.map((d) => [d, distance(domain, d)] as const).sort((x, y) => x[1] - y[1])[0]
  return far > 0 && far <= 2 ? `${email.slice(0, at).trim()}@${best}` : ''
}
