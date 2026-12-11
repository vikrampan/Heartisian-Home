// The policy pages payment providers and the law expect: contact details, terms, privacy, refunds, delivery.
// Plain and standard on purpose. Business details live here, in one place: anything left empty is not shown.
export const BUSINESS = {
  /** the registered legal name, if it is not simply "Heartisan Home" (a company, trust or person) */
  legalName: '',
  /** registered or office address */
  address: '',
  phone: '',
  gstin: '',
  /** name of the grievance officer (Consumer Protection (E-Commerce) Rules, 2020) */
  grievanceOfficer: '',
  email: 'hello@heartisanhome.com',
  paymentsEmail: 'payments@heartisanhome.com',
  grievanceEmail: 'grievance@heartisanhome.com',
  venue: 'Kanha Shanti Vanam, Telangana',
  updated: '11 December 2026',
}

export const POLICIES = {
  contact: 'Contact us',
  terms: 'Terms and conditions',
  privacy: 'Privacy policy',
  'refund-policy': 'Refund and cancellation policy',
  'shipping-policy': 'Delivery policy',
} as const
export type PolicySlug = keyof typeof POLICIES

