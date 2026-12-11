import type { ReactNode } from 'react'
import { onLinkClick, useTitle } from './lib'
import { Page } from './ui'
import { BUSINESS, POLICIES, type PolicySlug } from './business'

// The policy pages: contact details, terms, privacy, refunds and delivery. Business details are in ./business.
const operator = BUSINESS.legalName ? `Heartisan Home (operated by ${BUSINESS.legalName})` : 'Heartisan Home'

const Mail = ({ to }: { to: string }) => (
  <a href={`mailto:${to}`} className="font-semibold text-terracotta underline-offset-4 hover:underline">
    {to}
  </a>
)
const Policy = ({ slug, children }: { slug: PolicySlug; children: ReactNode }) => (
  <a href={`/${slug}`} onClick={onLinkClick} className="font-semibold text-terracotta underline-offset-4 hover:underline">
    {children}
  </a>
)

function Contact() {
  return (
    <>
      <p>We are happy to help with questions about our workshops, your booking, payments or anything else.</p>
      <dl>
        <dt>Questions and bookings</dt>
        <dd><Mail to={BUSINESS.email} /></dd>
        <dt>Payments and refunds</dt>
        <dd><Mail to={BUSINESS.paymentsEmail} /></dd>
        {BUSINESS.phone && (
          <>
            <dt>Phone</dt>
            <dd><a href={`tel:${BUSINESS.phone.replace(/\s/g, '')}`} className="font-semibold text-ink">{BUSINESS.phone}</a></dd>
          </>
        )}
        {BUSINESS.address && (
          <>
            <dt>Address</dt>
            <dd>{operator}<br />{BUSINESS.address}</dd>
          </>
        )}
        <dt>Where our workshops take place</dt>
        <dd>{BUSINESS.venue}</dd>
        {BUSINESS.gstin && (
          <>
            <dt>GSTIN</dt>
            <dd>{BUSINESS.gstin}</dd>
          </>
        )}
      </dl>
      <p>We reply within one to two working days. If your question is about a booking, you can also reply to any email we have sent you about it.</p>
      <h2>Grievances</h2>
      <p>
        If something has gone wrong and you would like to raise a complaint, write to our grievance officer
        {BUSINESS.grievanceOfficer ? `, ${BUSINESS.grievanceOfficer},` : ''} at <Mail to={BUSINESS.grievanceEmail} />. We acknowledge
        complaints within 48 hours and aim to resolve them within 30 days.
      </p>
    </>
  )
}

function Terms() {
  return (
    <>
      <p>
        These terms apply when you use heartisanhome.com and when you register for a workshop run by {operator} ("we", "us"). By registering
        or paying for a workshop, you agree to them, together with our <Policy slug="refund-policy">refund and cancellation policy</Policy> and{' '}
        <Policy slug="privacy">privacy policy</Policy>.
      </p>
      <h2>Workshops and registration</h2>
      <ul>
        <li>Each workshop page sets out its dates, venue, fee and what is included. Travel, and a stay unless the page says otherwise, are not included.</li>
        <li>You must be 18 or older to register, and the details you give us must be accurate.</li>
        <li>
          A place on a paid workshop is held for a limited time, shown on your booking page. Your place is confirmed only when we have received
          the full fee and sent you a confirmation email. A place that is not paid for in time is released.
        </li>
        <li>Your booking is personal to you. To send someone in your place, follow the refund and cancellation policy.</li>
      </ul>
      <h2>Fees and payment</h2>
      <ul>
        <li>Fees are in Indian rupees (₹) and are the full amount payable, including any applicable taxes.</li>
        <li>
          Online payments are processed securely by Razorpay. We never see or store your card, bank or UPI PIN details. If you pay to our
          UPI ID directly, your place is confirmed once we have matched your payment.
        </li>
        <li>Refunds follow our <Policy slug="refund-policy">refund and cancellation policy</Policy>.</li>
      </ul>
      <h2>Changes to a workshop</h2>
      <p>
        We may need to change a trainer, the timings or the order of sessions; we will tell you about any significant change. If we cancel
        or postpone a workshop, you can choose a full refund or a place at the new dates.
      </p>
      <h2>Safety and conduct</h2>
      <ul>
        <li>
          Workshops include practical building work with tools and materials. You take part at your own risk and must follow the trainers'
          safety instructions and use the protective equipment provided.
        </li>
        <li>Tell us before the workshop about any health condition that could affect your safety. You are responsible for your own health and fitness to take part.</li>
        <li>Kanha Shanti Vanam is free of alcohol, smoking and tobacco, and its campus rules apply to everyone on site.</li>
        <li>We may ask anyone who breaks these rules, or puts others at risk, to leave the workshop without a refund.</li>
        <li>You are responsible for your own belongings.</li>
      </ul>
      <h2>Photos and materials</h2>
      <p>
        We may take photos during workshops. We share photos of you only if you agreed to it when you registered. Workshop handouts and
        materials are for your own learning and may not be copied or used commercially. The content of this website belongs to us.
      </p>
      <h2>Our liability</h2>
      <p>
        As far as the law allows, our total liability for any claim connected with a workshop is limited to the fee you paid for it. We are
        not liable for indirect losses, such as travel or accommodation costs, or for events beyond our reasonable control, such as extreme
        weather, natural disasters, illness of a trainer, or orders of the authorities.
      </p>
      <h2>Law</h2>
      <p>These terms are governed by the laws of India, and the courts of Hyderabad, Telangana have jurisdiction.</p>
      <h2>Changes to these terms</h2>
      <p>
        We may update these terms. The version on this page when you register applies to your booking. Questions:{' '}
        <Mail to={BUSINESS.email} />.
      </p>
    </>
  )
}

function Refunds() {
  return (
    <>
      <p>We keep this simple. Notice periods count from the day we receive your cancellation to the first day of the workshop.</p>
      <h2>If you cancel</h2>
      <ul>
        <li>
          <strong>15 days or more before the workshop:</strong> a full refund, minus the payment gateway charges on online payments, which
          are not returned to us.
        </li>
        <li><strong>7 to 14 days before:</strong> a refund of 50% of the fee.</li>
        <li><strong>Less than 7 days before, or if you do not attend:</strong> no refund.</li>
      </ul>
      <p>
        You can cancel from your booking page (the link is in every email we send you about your booking) or by writing to{' '}
        <Mail to={BUSINESS.paymentsEmail} />. If you cannot come, you may instead send someone in your place at no cost: email us their name,
        email address and phone number before the workshop starts.
      </p>
      <h2>If we cancel or postpone</h2>
      <p>If we cancel or postpone a workshop, you can choose a full refund of everything you paid, with no deductions, or a place at the new dates.</p>
      <h2>No refunds for</h2>
      <ul>
        <li>days or sessions you miss, or leaving early;</li>
        <li>being asked to leave for breaking the campus rules or the trainers' safety instructions.</li>
      </ul>
      <h2>How refunds are paid</h2>
      <ul>
        <li>Once a refund is approved, we initiate it within 7 days.</li>
        <li>Online payments are refunded to the same card, bank account or UPI ID you paid with. Payments made directly to our UPI ID are refunded to the UPI ID they came from.</li>
        <li>After we initiate a refund, your bank may take another 5 to 7 working days to show it in your account.</li>
        <li>If you were charged twice for the same booking, we refund the extra payment in full.</li>
      </ul>
      <p>Questions about a payment or refund: <Mail to={BUSINESS.paymentsEmail} />.</p>
    </>
  )
}

function Privacy() {
  return (
    <>
      <p>
        This policy explains what personal information {operator} collects when you use this website and register for our workshops, and how
        we look after it, in line with India's Digital Personal Data Protection Act, 2023.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>What you give us when you register: your name, email address, phone number, city, background and building experience, an emergency contact, whether you need help with a stay, and your choice about photos.</li>
        <li>
          Payment details: the amount, the date, and a payment reference. Online payments are handled by Razorpay, so we never receive your
          card number, bank login or UPI PIN.
        </li>
        <li>Messages you send us.</li>
      </ul>
      <h2>How we use it</h2>
      <ul>
        <li>to manage your registration and payment, and send you emails about your booking;</li>
        <li>to keep you safe during the workshop, which is why we ask for an emergency contact;</li>
        <li>to plan and improve our workshops; and</li>
        <li>to keep the accounting records the law requires.</li>
      </ul>
      <p>We do not sell your information or use it for advertising.</p>
      <h2>Who we share it with</h2>
      <p>
        Only the people and services that help us run the workshops, and only what they need: our trainers and the venue, for the workshop
        itself; Razorpay, for payments; and the services that host this website, store our records securely and send our emails. We share
        information with the authorities only when the law requires it.
      </p>
      <h2>How long we keep it and how we protect it</h2>
      <p>
        Your information is stored securely, and only our team can see it. We keep it for as long as we need it for your workshop, and
        payment records for as long as tax law requires, after which it is deleted.
      </p>
      <h2>Cookies</h2>
      <p>
        This website does not use advertising or tracking cookies. Your browser keeps a few small settings for the site to work, such as
        where you paused our film.
      </p>
      <h2>Your rights</h2>
      <p>
        You can ask to see, correct or delete your personal information, or withdraw your consent to photos, by writing to{' '}
        <Mail to={BUSINESS.email} />. Complaints can go to our grievance officer at <Mail to={BUSINESS.grievanceEmail} />.
      </p>
      <h2>Changes</h2>
      <p>If we change this policy, we will update this page and the date below.</p>
    </>
  )
}

function Delivery() {
  return (
    <>
      <p>We do not sell or ship physical products. What you book with us is a place on an in-person workshop.</p>
      <ul>
        <li>Workshops take place at the venue and on the dates shown on each workshop page, usually {BUSINESS.venue}.</li>
        <li>
          When you pay online, your place is confirmed straight away and the confirmation arrives by email. When you pay to our UPI ID
          directly, we confirm your place by email once we have matched your payment, usually within one working day.
        </li>
        <li>The confirmation includes your booking link and a calendar invite. We send the practical details again two days before the workshop.</li>
      </ul>
      <p>If you have paid and have not heard from us within 24 hours, write to <Mail to={BUSINESS.paymentsEmail} />.</p>
    </>
  )
}

const BODIES: Record<PolicySlug, () => ReactNode> = {
  contact: Contact,
  terms: Terms,
  privacy: Privacy,
  'refund-policy': Refunds,
  'shipping-policy': Delivery,
}

export default function PolicyPage({ slug }: { slug: PolicySlug }) {
  const title = POLICIES[slug]
  useTitle(`${title} — Heartisan Home`)
  const Body = BODIES[slug]
  return (
    <Page>
      <section className="paper min-h-[70vh] pb-20 pt-10 md:pt-14">
        <div className="container-site max-w-3xl">
          <p className="eyebrow text-muted">Heartisan Home</p>
          <h1 className="mt-2 font-display text-[clamp(2.1rem,2.5vw+1.2rem,3.2rem)] leading-[1.1] text-ink">{title}</h1>
          <div className="mt-8 space-y-4 text-[1.0625rem] leading-relaxed text-ink/85 [&_dd]:mb-4 [&_dd]:text-ink [&_dl]:rounded-2xl [&_dl]:bg-white/60 [&_dl]:p-5 [&_dl]:ring-1 [&_dl]:ring-ink/8 [&_dt]:text-xs [&_dt]:uppercase [&_dt]:tracking-[0.1em] [&_dt]:text-muted [&_h2]:pt-4 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:text-ink [&_li]:pl-1 [&_strong]:text-ink [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
            <Body />
          </div>
          <p className="mt-10 border-t border-ink/10 pt-5 text-sm text-muted">Last updated {BUSINESS.updated}.</p>
          <nav aria-label="Policies" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {(Object.keys(POLICIES) as PolicySlug[])
              .filter((s) => s !== slug)
              .map((s) => (
                <Policy key={s} slug={s}>
                  {POLICIES[s]}
                </Policy>
              ))}
          </nav>
        </div>
      </section>
    </Page>
  )
}
