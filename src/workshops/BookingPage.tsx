import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ApiError,
  api,
  dateRange,
  feeLabel,
  firstName,
  isTouch,
  moment,
  onLinkClick,
  place,
  post,
  registrationNo,
  rupees,
  timings,
  useLoad,
  useTitle,
  type BookingView,
  type Registration,
} from './lib'
import { openCheckout, type Order } from './checkout'
import { paymentCode } from './helpers'
import ShareLinks from './ShareLinks'
import { coverFor } from './photos'
import { Icon, Loading, Page, PRIMARY, Problem, SECONDARY, Spinner } from './ui'

// Each person's private page, reached from the link in their emails. It shows where their registration stands and
// what to do next: pay (online with Razorpay; by UPI QR only when Razorpay is switched off), confirm an offered place,
// add the dates to a calendar, or cancel.

/** Celebrate a confirmed place once: when it is confirmed right after registering, or while the page is open. */
function useCelebration(token: string, status: Registration['status'] | undefined, fresh: boolean) {
  const [show, setShow] = useState(false)
  const was = useRef<Registration['status']>(undefined)
  useEffect(() => {
    if (!status) return
    const before = was.current
    was.current = status
    if (status !== 'confirmed' || (before ? before === 'confirmed' : !fresh)) return
    try {
      if (sessionStorage.getItem(`celebrated:${token}`)) return
      sessionStorage.setItem(`celebrated:${token}`, '1')
    } catch {
      // private browsing: celebrate anyway
    }
    // oxlint-disable-next-line react/set-state-in-effect -- whether to celebrate depends on sessionStorage, read here
    setShow(true)
    // paid from further down the page: bring "You're in" into view
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [status, fresh, token])
  return show
}

export default function BookingPage({ token, fresh }: { token: string; fresh: boolean }) {
  const { data, error, loading, set } = useLoad(`b:${token}`, () => api<BookingView>(`booking?token=${encodeURIComponent(token)}`))
  useTitle('Your booking — Heartisan Home')
  const celebrate = useCelebration(token, data?.registration.status, fresh)

  if (loading) return <Page><Loading label="Opening your booking" /></Page>
  if (error || !data) {
    return (
      <Page>
        <Problem title={error?.status === 404 ? 'We could not find this booking' : 'Your booking did not load'}>
          <p>{error?.status === 404 ? 'Please use the link in your email. If it still does not work, reply to that email and we will help.' : error?.message}</p>
        </Problem>
      </Page>
    )
  }

  const act = async (action: 'pay' | 'accept' | 'cancel', reference?: string) => set(await post<BookingView>('booking', { token, action, reference }))
  const r = data.registration
  const online = data.payment.method !== 'upi'

  return (
    <Page>
      <section className="paper min-h-[70vh] pb-20 pt-10 md:pt-14">
        <div className="container-site max-w-4xl">
          {celebrate && <Confetti />}
          <Status view={data} fresh={fresh} celebrate={celebrate} />
          <Progress r={r} online={online} />
          <div className="mt-10 grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-start">
            <div className="space-y-6">
              {r.status === 'held' && r.amount_inr > 0 && !online && <Pay view={data} act={act} />}
              {r.status === 'held' && r.amount_inr > 0 && online && <PayOnline view={data} token={token} fresh={fresh} onPaid={set} />}
              {data.registration.status === 'held' && data.registration.amount_inr === 0 && <Accept view={data} act={act} />}
              {data.registration.status === 'confirmed' && <Calendar view={data} token={token} />}
              <Details r={data.registration} />
            </div>
            <aside className="space-y-6">
              <Help view={data} />
              {!['cancelled', 'expired'].includes(data.registration.status) && <Share r={data.registration} />}
              {['held', 'verifying', 'confirmed', 'waitlisted', 'interested'].includes(data.registration.status) && <Cancel r={data.registration} act={act} />}
            </aside>
          </div>
        </div>
      </section>
    </Page>
  )
}

type StatusCopy = { stamp: string; tone: string; heading: string; text: string; icon: Parameters<typeof Icon>[0]['name']; badge: string }

const LOOK: Record<Registration['status'], Pick<StatusCopy, 'icon' | 'badge'>> = {
  confirmed: { icon: 'check', badge: 'bg-sage-soft text-sage' },
  held: { icon: 'hourglass', badge: 'bg-ochre-soft text-ochre' },
  verifying: { icon: 'clock', badge: 'bg-sky-soft text-sky' },
  interested: { icon: 'calendar', badge: 'bg-ochre-soft text-ochre' },
  waitlisted: { icon: 'clock', badge: 'bg-sky-soft text-sky' },
  cancelled: { icon: 'close', badge: 'bg-ink/8 text-muted' },
  expired: { icon: 'hourglass', badge: 'bg-ink/8 text-muted' },
}

function statusCopy(r: Registration, online: boolean): StatusCopy {
  return { ...statusText(r, online), ...LOOK[r.status] }
}

function statusText(r: Registration, online: boolean) {
  const paid = r.amount_inr > 0
  switch (r.status) {
    case 'confirmed':
      return {
        stamp: 'Confirmed',
        tone: 'text-[#4d5a2e] border-[#4d5a2e]',
        heading: `You're in, ${firstName(r.name)}`,
        text: `${r.paid_inr > 0 ? `Thank you for your payment of ${rupees(r.paid_inr)}. ` : ''}Your place is confirmed. We will email you a reminder with the practical details two days before.`,
      }
    case 'held':
      if (paid && online) return { stamp: 'Payment due', tone: '', heading: 'Complete your payment', text: `Pay below to confirm your place. We keep it for you until ${moment(r.hold_until)}.` }
      return paid
        ? { stamp: 'Place held', tone: 'text-terracotta border-terracotta', heading: 'Pay to confirm your place', text: `Your place is held until ${moment(r.hold_until)}. Pay by UPI below, then send us the payment reference.` }
        : { stamp: 'Place offered', tone: 'text-terracotta border-terracotta', heading: 'A place is waiting for you', text: `Please confirm it by ${moment(r.hold_until)}, or it goes to the next person waiting.` }
    case 'verifying':
      return { stamp: 'Checking', tone: 'text-coast border-coast', heading: "We're checking your payment", text: `Thank you. We have your payment reference ${r.payment_reference ?? ''}, and will confirm your place by email once it is matched, usually within a day.` }
    case 'interested':
      return {
        stamp: 'On the list',
        tone: 'text-[#7a4a26] border-[#7a4a26]',
        heading: "You're on the list",
        text: "Thank you for your interest. As soon as registration opens, we'll email you and invite you to book before anyone else. There is nothing to pay now.",
      }
    case 'waitlisted':
      return { stamp: `Waitlist #${r.waitlist_position ?? ''}`, tone: 'text-coast border-coast', heading: "You're on the waitlist", text: 'The workshop is full right now. If a place opens up, we will email you straight away.' }
    case 'cancelled':
      return { stamp: 'Cancelled', tone: 'text-muted border-muted', heading: 'This registration is cancelled', text: r.cancel_reason ?? '' }
    case 'expired':
      return {
        stamp: 'Hold ended',
        tone: 'text-muted border-muted',
        heading: 'Your hold has ended',
        text: online
          ? 'We did not receive your payment in time, so the place was released. If money left your account, reply to our email and we will sort it out.'
          : 'We did not receive a payment reference in time, so the place was released. If you did pay, reply to our email with your payment reference and we will sort it out.',
      }
  }
}

function Status({ view, fresh, celebrate }: { view: BookingView; fresh: boolean; celebrate: boolean }) {
  const r = view.registration
  const s = statusCopy(r, view.payment.method !== 'upi')
  const no = registrationNo(r)
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
      <span aria-hidden="true" className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl ${s.badge} ${celebrate ? 'reg-ring' : ''}`}>
        {celebrate ? (
          <svg viewBox="0 0 24 24" fill="none" className="h-9 w-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" className="reg-tick" />
          </svg>
        ) : (
          <Icon name={s.icon} className="h-8 w-8" />
        )}
      </span>
      <div className="min-w-0">
        <p className="eyebrow text-muted">{fresh ? 'Thank you for registering' : 'Your booking'} · {s.stamp}</p>
        <h1 className={`mt-2 font-display text-[clamp(2.1rem,2.5vw+1.2rem,3.2rem)] leading-[1.1] text-ink ${celebrate ? 'reg-rise' : ''}`}>{s.heading}</h1>
        {s.text && <p className="mt-3 max-w-xl text-[1.0625rem] leading-relaxed text-muted">{s.text}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          {no && <RegistrationNo no={no} />}
          <p className="text-sm text-muted">We have also emailed this to {r.email}.</p>
        </div>
      </div>
    </div>
  )
}

/** The number people quote when they write to us, with a copy button. */
function RegistrationNo({ no }: { no: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(no).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        })
      }}
      title="Copy your registration number"
      className="group inline-flex items-center gap-2 rounded-full bg-white/80 py-1.5 pl-3.5 pr-2.5 text-sm ring-1 ring-ink/10 transition hover:ring-terracotta/40"
    >
      <span className="text-muted">Registration no.</span>
      <strong className="font-semibold tracking-wide text-ink">{no}</strong>
      <span className="flex h-6 w-6 items-center justify-center rounded-full text-terracotta transition group-hover:bg-terracotta/10">
        <Icon name={copied ? 'check' : 'copy'} className="h-3.5 w-3.5" />
      </span>
      <span className="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</span>
    </button>
  )
}

const CONFETTI = ['#9f5738', '#c98a4b', '#6f7d4a', '#4f7a8a', '#d8b26a', '#b5654a']

/** A short burst of paper confetti from the top of the page; skipped for people who ask for less motion. */
function Confetti() {
  const [done, setDone] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setDone(true), 4500)
    return () => clearTimeout(t)
  }, [])
  const [bits] = useState(() =>
    Array.from({ length: 46 }, (_, i) => ({
      left: `${4 + Math.random() * 92}%`,
      color: CONFETTI[i % CONFETTI.length],
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      round: Math.random() < 0.3,
      delay: Math.random() * 0.5,
      dx: `${(Math.random() - 0.5) * 160}px`,
      dy: `${55 + Math.random() * 40}vh`,
      turn: `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540)}deg`,
      time: `${2.2 + Math.random() * 1.4}s`,
    })),
  )
  if (done) return null
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0 motion-reduce:hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="reg-confetti absolute top-[-16px] block"
          style={{
            left: b.left,
            width: b.w,
            height: b.round ? b.w : b.h,
            borderRadius: b.round ? '50%' : 2,
            background: b.color,
            animationDelay: `${b.delay}s`,
            ['--dx' as string]: b.dx,
            ['--dy' as string]: b.dy,
            ['--turn' as string]: b.turn,
            ['--time' as string]: b.time,
          }}
        />
      ))}
    </div>
  )
}

function useCountdown(until: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  if (!until) return ''
  const mins = Math.max(0, Math.round((Date.parse(until) - now) / 60_000))
  const d = Math.floor(mins / 1440)
  const h = Math.floor((mins % 1440) / 60)
  const m = mins % 60
  if (d) return `${d} ${d === 1 ? 'day' : 'days'} ${h} ${h === 1 ? 'hour' : 'hours'} left`
  if (h) return `${h} ${h === 1 ? 'hour' : 'hours'} ${m} min left`
  return `${m} min left`
}

function Pay({ view, act }: { view: BookingView; act: (a: 'pay', ref: string) => Promise<void> }) {
  const r = view.registration
  const code = paymentCode(r.token)
  // spaces as %20 and a plain @: what UPI apps expect (some show "+" literally)
  const enc = (v: string) => encodeURIComponent(v).replace(/%40/g, '@')
  const upi = `upi://pay?pa=${enc(view.payment.upi_id)}&pn=${enc(view.payment.payee_name)}&am=${r.amount_inr.toFixed(2)}&cu=INR&tn=${enc(code)}`
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const left = useCountdown(r.hold_until)

  const ownQr = view.payment.qr_url

  useEffect(() => {
    if (ownQr) return
    let live = true
    import('qrcode')
      .then((QR) => QR.toDataURL(upi, { margin: 1, width: 480, errorCorrectionLevel: 'M', color: { dark: '#2b2620', light: '#ffffff' } }))
      .then((url) => live && setQr(url))
    return () => {
      live = false
    }
  }, [upi, ownQr])

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await act('pay', reference)
    } catch (err) {
      setProblem((err as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-white/70 ring-1 ring-ink/8">
      <div className="flex items-center justify-between gap-4 bg-moss px-5 py-4 text-paper sm:px-7">
        <p className="font-display text-xl">1. Pay {rupees(r.amount_inr)} by UPI</p>
        <p className="shrink-0 rounded-full bg-paper/12 px-3 py-1 text-xs font-semibold">{left}</p>
      </div>
      <div className="grid gap-6 p-5 sm:grid-cols-[13rem_1fr] sm:p-7">
        <div className="mx-auto w-full max-w-[13rem]">
          {ownQr ? (
            <>
              <img src={ownQr} alt={`UPI QR code to pay ${view.payment.payee_name} (${view.payment.upi_id})`} className="w-full rounded-xl ring-1 ring-ink/10" />
              <p className="mt-2 text-center text-xs leading-snug text-muted">
                Scan with any UPI app and enter <strong className="text-ink">{rupees(r.amount_inr)}</strong>
              </p>
              <a href={ownQr} download="heartisan-home-upi-qr" target="_blank" rel="noopener noreferrer" className="mt-1 block text-center text-xs font-semibold text-terracotta hover:underline">
                Save the QR to scan from your gallery
              </a>
            </>
          ) : (
            <>
              <div className="aspect-square rounded-xl bg-white p-2 ring-1 ring-ink/10">
                {qr ? <img src={qr} alt={`UPI QR code to pay ${rupees(r.amount_inr)} to ${view.payment.payee_name}`} className="h-full w-full" /> : <div className="flex h-full items-center justify-center text-muted"><Spinner /></div>}
              </div>
              <p className="mt-2 text-center text-xs text-muted">Scan with any UPI app</p>
            </>
          )}
        </div>
        <div className="space-y-4">
          {isTouch() && (
            <a href={upi} className={`${PRIMARY} h-12 w-full px-6`}>
              <Icon name="phone" className="h-5 w-5" />
              Pay in my UPI app
            </a>
          )}
          <dl className="space-y-3 text-[0.9375rem]">
            <div>
              <dt className="text-xs uppercase tracking-[0.1em] text-muted">UPI ID</dt>
              <dd className="mt-0.5 flex items-center gap-2 font-semibold text-ink">
                <span className="break-all">{view.payment.upi_id}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(view.payment.upi_id).then(() => {
                      setCopied(true)
                      setTimeout(() => setCopied(false), 2000)
                    })
                  }}
                  className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-terracotta hover:bg-terracotta/10"
                >
                  <Icon name={copied ? 'check' : 'copy'} className="h-3.5 w-3.5" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.1em] text-muted">Name</dt>
              <dd className="mt-0.5 font-semibold text-ink">{view.payment.payee_name}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.1em] text-muted">Amount</dt>
              <dd className="mt-0.5 font-semibold text-ink">{rupees(r.amount_inr)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.1em] text-muted">Payment note</dt>
              <dd className="mt-0.5 font-semibold text-ink">
                {code} <span className="font-normal text-muted">{ownQr ? '(add it as the note if your app allows)' : '(filled in when you scan)'}</span>
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <form onSubmit={send} className="border-t border-ink/8 bg-paper/50 p-5 sm:p-7">
        <label htmlFor="reference" className="font-display text-xl text-ink">
          2. Send us the payment reference
        </label>
        <p className="mt-1 text-sm text-muted">
          After paying, your UPI app shows a 12-digit UTR or transaction ID. Enter it here so we can match your payment.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            id="reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="e.g. 4401 2233 9876"
            autoComplete="off"
            className="h-12 flex-1 rounded-xl border border-ink/15 bg-white px-4 text-base text-ink outline-none focus:border-terracotta focus:ring-2 focus:ring-terracotta/20"
          />
          <button type="submit" disabled={busy || reference.trim().length < 4} className={`${PRIMARY} h-12 px-6`}>
            {busy && <Spinner className="h-4 w-4" />}
            I have paid
          </button>
        </div>
        {problem && <p role="alert" className="mt-3 text-sm text-terracotta">{problem}</p>}
      </form>
    </div>
  )
}

// Online payment: Razorpay's checkout opens over the page. When it is the only way to pay, it opens by itself right after
// registering, once.
function PayOnline({ view, token, fresh, onPaid }: { view: BookingView; token: string; fresh: boolean; onPaid: (v: BookingView) => void }) {
  const r = view.registration
  const left = useCountdown(r.hold_until)
  const [state, setState] = useState<'idle' | 'opening' | 'open' | 'confirming'>('idle')
  const [problem, setProblem] = useState('')
  const opened = useRef(false)
  const paid = useRef(false)

  async function pay() {
    setProblem('')
    setState('opening')
    try {
      const order = await post<Order>('booking', { token, action: 'pay_online' })
      await openCheckout(order, {
        paid: async (response) => {
          paid.current = true
          setProblem('')
          setState('confirming')
          try {
            onPaid(await post<BookingView>('booking', { token, action: 'paid_online', ...response }))
          } catch (e) {
            setProblem((e as ApiError).message)
            setState('idle')
          }
        },
        failed: (message) => setProblem(message),
        closed: () => {
          setState((now) => (now === 'confirming' ? now : 'idle'))
          // still to pay: the email with the payment link goes out now (only once, however often this happens)
          if (!paid.current) void post('booking', { token, action: 'pay_later' }).catch(() => undefined)
        },
      })
      setState((now) => (now === 'opening' ? 'open' : now))
    } catch (e) {
      setProblem((e as Error).message)
      setState('idle')
    }
  }

  useEffect(() => {
    if (!fresh || opened.current) return
    opened.current = true
    let first = true
    try {
      first = !sessionStorage.getItem(`checkout:${token}`)
      sessionStorage.setItem(`checkout:${token}`, '1')
    } catch {
      // private browsing: open it anyway
    }
    if (first) void pay()
    // only when the page first opens after registering
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const label = {
    idle: `Pay ${rupees(r.amount_inr)} securely`,
    opening: 'Opening secure checkout…',
    open: 'Complete the payment in the window',
    confirming: 'Confirming your payment…',
  }[state]

  return (
    <div className="overflow-hidden rounded-2xl bg-white/70 ring-1 ring-ink/8">
      <div className="flex items-center justify-between gap-4 bg-moss px-5 py-4 text-paper sm:px-7">
        <p className="font-display text-xl">Pay {rupees(r.amount_inr)} to confirm</p>
        {left && <p className="shrink-0 rounded-full bg-paper/12 px-3 py-1 text-xs font-semibold">{left}</p>}
      </div>
      <div className="p-5 sm:p-7">
        <button
          type="button"
          onClick={pay}
          disabled={state !== 'idle'}
          className={`${PRIMARY} h-14 w-full text-base shadow-[0_12px_24px_-12px_rgb(159_87_56/0.8)]`}
        >
          {state === 'idle' ? <Icon name="lock" className="h-5 w-5" /> : <Spinner className="h-5 w-5" />}
          {label}
        </button>
        <p className="mt-3 text-center text-sm text-muted">UPI · Debit and credit cards</p>
        {problem && (
          <p role="alert" className="mt-4 rounded-xl bg-blush-soft px-4 py-3 text-sm text-[#8a3a26]">
            {problem}
          </p>
        )}
        <p className="mt-5 flex items-start gap-2.5 border-t border-ink/8 pt-4 text-xs leading-relaxed text-muted">
          <Icon name="shield" className="mt-px h-4 w-4 shrink-0 text-sage" />
          Payments are processed securely by Razorpay; we never see your card or bank details. Your place is confirmed the
          moment you pay, and the confirmation arrives by email.
        </p>
      </div>
    </div>
  )
}

function Accept({ view, act }: { view: BookingView; act: (a: 'accept') => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const left = useCountdown(view.registration.hold_until)
  return (
    <div className="rounded-2xl bg-moss p-6 text-paper sm:p-8">
      <p className="eyebrow text-clay">{left}</p>
      <p className="mt-2 font-display text-2xl">Would you like this place?</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await act('accept')
          } catch (e) {
            setProblem((e as ApiError).message)
          } finally {
            setBusy(false)
          }
        }}
        className={`${PRIMARY} mt-5 h-12 px-7`}
      >
        {busy && <Spinner className="h-4 w-4" />}
        Confirm my place
      </button>
      {problem && <p role="alert" className="mt-3 text-sm text-clay">{problem}</p>}
    </div>
  )
}

function Calendar({ view, token }: { view: BookingView; token: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-moss p-6 text-paper sm:flex-row sm:items-center sm:justify-between sm:p-7">
      <div>
        <p className="font-display text-xl">Add it to your calendar</p>
        <p className="mt-1 text-sm text-paper/75">{dateRange(view.registration.workshop.starts_on, view.registration.workshop.ends_on)}</p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <a href={`/api/booking?token=${encodeURIComponent(token)}&format=ics`} className={`${PRIMARY} h-11 px-5 text-sm`}>
          <Icon name="calendar" className="h-4 w-4" />
          Calendar file
        </a>
        {view.calendar && (
          <a href={view.calendar} target="_blank" rel="noopener noreferrer" className={`${SECONDARY} h-11 border-paper/40 px-5 text-sm text-paper hover:border-paper hover:bg-paper hover:text-ink`}>
            Google Calendar
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>
    </div>
  )
}

function Details({ r }: { r: Registration }) {
  const w = r.workshop
  const rows: [string, string][] = [
    ['Dates', dateRange(w.starts_on, w.ends_on)],
    ['Timings', timings(w.daily_start, w.daily_end)],
    ['Venue', place(w)],
    ['Fee', r.status === 'interested' ? feeLabel(w) : r.amount_inr ? rupees(r.amount_inr) : 'Free'],
    ['Registered as', `${r.name} · ${r.email} · ${r.phone}`],
  ]
  return (
    <div className="overflow-hidden rounded-2xl bg-white/60 ring-1 ring-ink/8">
      <img src={coverFor(w).src} srcSet={coverFor(w).srcSet || undefined} sizes="(min-width: 1024px) 520px, 100vw" alt="" style={{ objectPosition: coverFor(w).focus }} className="h-40 w-full object-cover sm:h-48" />
      <div className="p-5 sm:p-7">
      <p className="eyebrow text-muted">The workshop</p>
      <h2 className="mt-2 font-display text-[1.55rem] leading-snug text-ink">
        <a href={`/workshops/${w.slug}`} onClick={onLinkClick} className="underline-offset-4 hover:underline">
          {w.title}
        </a>
      </h2>
      <dl className="mt-5 divide-y divide-ink/8">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="grid gap-1 py-3 sm:grid-cols-[8.5rem_1fr]">
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="break-words text-[0.9375rem] text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      </div>
    </div>
  )
}

function Help({ view }: { view: BookingView }) {
  return (
    <div className="rounded-2xl bg-sky-soft p-6">
      <p className="font-display text-xl text-ink">Questions?</p>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted">
        {view.contact_email ? (
          <>
            Write to us at{' '}
            <a href={`mailto:${view.contact_email}`} className="font-semibold text-terracotta underline-offset-4 hover:underline">
              {view.contact_email}
            </a>
            , or simply reply to any of our emails.
          </>
        ) : (
          'Simply reply to any of our emails and the team will help.'
        )}
      </p>
      <p className="mt-4 text-sm text-muted">Keep this page's link private: it is your booking.</p>
    </div>
  )
}

function Cancel({ r, act }: { r: Registration; act: (a: 'cancel') => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const paid = r.paid_inr > r.refunded_inr || (r.amount_inr > 0 && (r.status === 'verifying' || r.status === 'confirmed'))
  return (
    <div className="rounded-2xl p-6 ring-1 ring-ink/10">
      <p className="font-semibold text-ink">Can't come any more?</p>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        {r.status === 'waitlisted' || r.status === 'interested' ? 'You can leave the list at any time.' : 'Please let us know, so your place can go to someone waiting.'}
        {paid && ' You have paid, so our team will contact you about a refund.'}
      </p>
      {asking ? (
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await act('cancel')
              } catch (e) {
                setProblem((e as ApiError).message)
              } finally {
                setBusy(false)
                setAsking(false)
              }
            }}
            className={`${PRIMARY} h-11 px-5 text-sm`}
          >
            {busy && <Spinner className="h-4 w-4" />}
            Yes, cancel it
          </button>
          <button type="button" onClick={() => setAsking(false)} className={`${SECONDARY} h-11 px-5 text-sm`}>
            Keep my place
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="mt-4 text-sm font-semibold text-terracotta underline-offset-4 hover:underline">
          {r.status === 'waitlisted' || r.status === 'interested' ? 'Leave the list' : 'Cancel my registration'}
        </button>
      )}
      {problem && <p role="alert" className="mt-3 text-sm text-terracotta">{problem}</p>}
    </div>
  )
}

/** Where this registration is on its way to a confirmed place. */
function Progress({ r, online }: { r: Registration; online: boolean }) {
  const paid = r.amount_inr > 0
  const paying = online || r.payment_method === 'razorpay' ? ['Registered', 'Paid', 'Confirmed'] : ['Place reserved', 'Payment sent', 'Confirmed']
  const flows: Partial<Record<Registration['status'], [string[], number]>> = {
    held: paid ? [paying, 1] : [['Place offered', 'Confirmed'], 1],
    verifying: [paying, 2],
    confirmed: paid ? [paying, 3] : [['Registered', 'Confirmed'], 2],
    waitlisted: [['On the waitlist', 'Place offered', 'Confirmed'], 1],
    interested: [['On the list', 'Details announced', 'Place offered'], 1],
  }
  const flow = flows[r.status]
  if (!flow) return null
  const [steps, current] = flow
  return (
    <ol aria-label="Progress" className="mt-8 flex items-start rounded-2xl bg-white/60 p-4 ring-1 ring-ink/8 sm:p-5">
      {steps.map((label, i) => {
        const done = i < current
        const now = i === current
        return (
          <li key={label} className="relative flex flex-1 flex-col items-center text-center" aria-current={now ? 'step' : undefined}>
            {i > 0 && (
              <span aria-hidden="true" className={`absolute right-1/2 top-[0.95rem] h-[3px] w-full -translate-y-1/2 rounded-full ${done || now ? 'bg-terracotta/70' : 'bg-ink/10'}`} />
            )}
            <span
              className={`relative z-10 flex h-[1.9rem] w-[1.9rem] items-center justify-center rounded-full text-xs font-bold ${
                done ? 'bg-terracotta text-white' : now ? 'bg-paper text-terracotta ring-2 ring-terracotta' : 'bg-paper text-muted ring-1 ring-ink/15'
              }`}
            >
              {done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`mt-2 px-1 text-xs leading-tight sm:text-sm ${done || now ? 'font-semibold text-ink' : 'text-muted'}`}>{label}</span>
            {now && <span className="sr-only"> (current step)</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** Coming with a friend? The workshop's link, ready to send. */
function Share({ r }: { r: Registration }) {
  const url = `${window.location.origin}/workshops/${r.workshop.slug}`
  const text = `I'm joining "${r.workshop.title}" at ${r.workshop.venue}. Come along?`
  return (
    <div className="rounded-2xl bg-ochre-soft p-6">
      <p className="font-display text-xl text-ink">Coming with a friend?</p>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">Building is better together. Send them the workshop.</p>
      <ShareLinks url={url} title={r.workshop.title} text={text} className="mt-4" />
    </div>
  )
}

