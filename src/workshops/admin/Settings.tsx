import { useState, type ReactNode } from 'react'
import { useLoad, type ApiError, type Settings as SettingsData } from '../lib'
import { Spinner } from '../ui'
import { Badge, Busy, Card, Field, Input, Note } from './kit'
import { BTN_PLAIN, BTN_PRIMARY } from './util'
import { admin, uploadPhoto } from './session'

// How people pay: Razorpay (confirmed automatically), the UPI QR (the team checks each payment), or both.
function PaymentMethod({ form, set }: { form: SettingsData; set: <K extends keyof SettingsData>(k: K, v: SettingsData[K]) => void }) {
  const rzp = form.razorpay
  const keys = (
    <span className="mt-2 flex flex-wrap items-center gap-2">
      {rzp ? (
        rzp.mode === 'live' ? <Badge label="Live keys" tone="bg-[#e1e6cc] text-[#46542a]" /> : <Badge label="Test keys: no real money moves" tone="bg-ochre-soft text-[#7a5212]" />
      ) : (
        <Badge label="Keys not added yet" tone="bg-ink/8 text-muted" />
      )}
      {rzp && !rzp.webhook && <span className="text-xs text-muted">Webhook not set up yet</span>}
    </span>
  )
  const option = (value: SettingsData['payment_method'], title: string, text: string, extra?: ReactNode, disabled = false) => (
    <label
      className={`flex gap-3 rounded-xl p-4 ring-1 transition-colors ${disabled ? 'cursor-not-allowed opacity-60 ring-ink/10' : 'cursor-pointer'} ${
        form.payment_method === value ? 'bg-terracotta/5 ring-2 ring-terracotta' : 'ring-ink/12 hover:ring-ink/30'
      }`}
    >
      <input
        type="radio"
        name="payment_method"
        checked={form.payment_method === value}
        disabled={disabled}
        onChange={() => set('payment_method', value)}
        className="mt-1 h-4 w-4 shrink-0 accent-[#9f5738]"
      />
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-sm leading-snug text-muted">{text}</span>
        {extra}
      </span>
    </label>
  )
  return (
    <fieldset>
      <legend className="mb-3 text-sm font-semibold text-ink">How people pay</legend>
      <div className="grid gap-3 lg:grid-cols-3">
        {option(
          'razorpay',
          'Online with Razorpay',
          'UPI, cards, net banking and wallets. Places are confirmed automatically the moment people pay, and you can refund from each participant’s page.',
          keys,
          !rzp,
        )}
        {option(
          'both',
          'Razorpay and your UPI QR',
          'People pay online with Razorpay, or choose to pay to your own UPI ID and send the reference. You check only those UPI payments here.',
          keys,
          !rzp,
        )}
        {option('upi', 'UPI QR only', 'People scan your QR, pay, and send the payment reference. You match each payment in your UPI account and confirm it here.')}
      </div>
      {form.payment_method === 'both' && !form.upi_id.trim() && (
        <p className="mt-3 rounded-lg bg-ochre-soft px-3 py-2 text-sm text-[#7a5212]">Add your UPI ID below to offer both ways to pay.</p>
      )}
      {form.payment_method !== 'upi' && rzp?.mode === 'test' && (
        <p className="mt-3 rounded-lg bg-ochre-soft px-3 py-2 text-sm text-[#7a5212]">
          With test keys, the website’s checkout is in test mode: nobody can pay real money. Switch to live keys before opening registration.
        </p>
      )}
    </fieldset>
  )
}

export default function Settings({ email }: { email: string }) {
  const settings = useLoad('settings', () => admin<SettingsData>('settings'))
  const admins = useLoad('admins', () => admin<{ email: string; created_at: string }[]>('admins'))
  const [edits, setForm] = useState<SettingsData | null>(null)
  const form = edits ?? settings.data ?? null
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const [newAdmin, setNewAdmin] = useState('')
  const [adminProblem, setAdminProblem] = useState('')

  if (settings.error) return <Note>{settings.error.message}</Note>
  if (!form) return <Busy />
  const set = <K extends keyof SettingsData>(k: K, v: SettingsData[K]) => setForm({ ...form, [k]: v })

  return (
    <div className="space-y-6">
      <h1 className="font-display text-[2rem] leading-tight text-ink">Settings</h1>
      <Card title="Payments">
        <PaymentMethod form={form} set={set} />
        <p className="mb-3 mt-6 text-sm font-semibold text-ink">
          UPI QR{' '}
          {form.payment_method === 'razorpay' && <span className="font-normal text-muted">(kept as a backup: used only if you switch back)</span>}
          {form.payment_method === 'both' && <span className="font-normal text-muted">(offered as the second choice, under the online payment)</span>}
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="UPI ID people pay to" hint="Shown with a QR code on each booking page. A business (merchant) UPI ID works most reliably for payments from links.">
            <Input value={form.upi_id} onChange={(e) => set('upi_id', e.target.value)} placeholder="name@bank" />
          </Field>
          <Field label="Name shown for the payment">
            <Input value={form.payee_name} onChange={(e) => set('payee_name', e.target.value)} />
          </Field>
          <div>
            <p className="mb-1 text-sm font-semibold text-ink">Your UPI QR code (optional)</p>
            <div className="flex items-start gap-3">
              {form.upi_qr_url && <img src={form.upi_qr_url} alt="Your UPI QR code" className="h-28 w-auto rounded-lg ring-1 ring-ink/10" />}
              <div className="space-y-2">
                <label className={`${BTN_PLAIN} cursor-pointer`}>
                  {form.upi_qr_url ? 'Replace QR' : 'Upload QR'}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      try {
                        set('upi_qr_url', await uploadPhoto(file, 'qr'))
                      } catch (err) {
                        setMessage({ tone: 'error', text: (err as Error).message })
                      }
                    }}
                  />
                </label>
                {form.upi_qr_url && (
                  <button type="button" onClick={() => set('upi_qr_url', '')} className="block text-sm font-semibold text-terracotta hover:underline">
                    Remove (draw one from the UPI ID instead)
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-xs leading-snug text-muted">Shown on booking pages. It must pay the UPI ID above. Save settings after uploading.</p>
          </div>
          <Field label="Hold an unpaid place for (hours)" hint="Default for every paid workshop; each workshop can change it.">
            <Input type="number" min={1} max={336} value={form.default_hold_hours} onChange={(e) => set('default_hold_hours', Number(e.target.value))} />
          </Field>
        </div>
      </Card>
      <Card title="Emails">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Team alerts go to" hint="New registrations, payments to check and cancellations. Leave empty for no alerts.">
            <Input type="email" value={form.team_email} onChange={(e) => set('team_email', e.target.value)} />
          </Field>
          <Field label="Replies from participants go to" hint="Shown on booking pages as the contact address.">
            <Input type="email" value={form.reply_to} onChange={(e) => set('reply_to', e.target.value)} />
          </Field>
        </div>
      </Card>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setMessage(null)
            try {
              settings.set(await admin<SettingsData>('save_settings', form))
              setMessage({ tone: 'ok', text: 'Saved.' })
            } catch (e) {
              setMessage({ tone: 'error', text: (e as ApiError).message })
            } finally {
              setBusy(false)
            }
          }}
          className={`${BTN_PRIMARY} h-11 px-6`}
        >
          {busy && <Spinner className="h-4 w-4" />} Save settings
        </button>
        {message && <Note tone={message.tone}>{message.text}</Note>}
      </div>

      <Card title="Who can sign in to the admin">
        <p className="text-sm text-muted">
          Each person also needs a login: add them in Supabase under Authentication, Users, with the same email.
        </p>
        {admins.loading && <Busy />}
        <ul className="mt-4 divide-y divide-ink/8">
          {admins.data?.map((a) => (
            <li key={a.email} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-ink">
                {a.email} {a.email === email && <span className="text-muted">(you)</span>}
              </span>
              {a.email !== email && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm(`Remove ${a.email}? They will no longer be able to open the admin.`)) return
                    try {
                      admins.set(await admin('set_admin', { email: a.email, remove: true }))
                    } catch (e) {
                      setAdminProblem((e as ApiError).message)
                    }
                  }}
                  className="text-sm font-semibold text-[#a13a28] hover:underline"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newAdmin.trim())) return setAdminProblem('Enter a valid email.')
            try {
              admins.set(await admin('set_admin', { email: newAdmin.trim() }))
              setNewAdmin('')
              setAdminProblem('')
            } catch (err) {
              setAdminProblem((err as ApiError).message)
            }
          }}
        >
          <Input type="email" value={newAdmin} onChange={(e) => setNewAdmin(e.target.value)} placeholder="name@example.com" aria-label="Email to add" />
          <button type="submit" className={`${BTN_PLAIN} shrink-0`}>Add admin</button>
        </form>
        {adminProblem && <div className="mt-2"><Note>{adminProblem}</Note></div>}
      </Card>
    </div>
  )
}
