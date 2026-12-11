import { createHmac, timingSafeEqual } from 'node:crypto'

// Razorpay, through its REST API (https://razorpay.com/docs/api/). Server only: the key secret never reaches the
// browser. The browser gets the key id and an order id, opens Razorpay's checkout, and hands back what Razorpay
// returns, which we check here (the signature and the payment itself) before a place is confirmed.

export interface RazorpayPayment {
  id: string
  order_id: string | null
  amount: number
  currency: string
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed'
  method: string
  notes: Record<string, string> | []
  error_description?: string | null
}

export interface RazorpayOrder {
  id: string
  amount: number
  currency: string
  receipt: string
  status: 'created' | 'attempted' | 'paid'
  notes: Record<string, string> | []
}

export interface RazorpayRefund {
  id: string
  amount: number
  status: string
}

export interface Razorpay {
  keyId: string
  mode: 'test' | 'live'
  /** whether a webhook secret is set, so Razorpay's webhook can be accepted */
  webhook: boolean
  createOrder(o: { amount: number; receipt: string; notes: Record<string, string> }): Promise<RazorpayOrder>
  payment(id: string): Promise<RazorpayPayment>
  /** the payments made against an order, newest first */
  orderPayments(orderId: string): Promise<RazorpayPayment[]>
  capture(id: string, amount: number): Promise<RazorpayPayment>
  refund(paymentId: string, amount: number, notes: Record<string, string>): Promise<RazorpayRefund>
  /** the signature checkout returns after a payment: HMAC-SHA256 of "order_id|payment_id" with the key secret */
  checkoutSignatureOk(orderId: string, paymentId: string, signature: string): boolean
  /** the signature on a webhook: HMAC-SHA256 of the raw body with the webhook secret */
  webhookSignatureOk(rawBody: string, signature: string): boolean
}

export class RazorpayError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function same(expected: string, given: string) {
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('hex')

/** Razorpay from the environment (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET), or null if not set. */
export function razorpayFromEnv(env: Record<string, string | undefined> = process.env): Razorpay | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim() ?? ''
  const secret = env.RAZORPAY_KEY_SECRET?.trim() ?? ''
  const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? ''
  if (!keyId || !secret) return null
  const auth = `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`

  async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: { authorization: auth, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    })
    const data = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } }
    if (!res.ok) throw new RazorpayError(res.status, data.error?.description || `Razorpay answered ${res.status}`)
    return data
  }

  return {
    keyId,
    mode: keyId.startsWith('rzp_live_') ? 'live' : 'test',
    webhook: !!webhookSecret,
    createOrder: ({ amount, receipt, notes }) => call('POST', '/orders', { amount, currency: 'INR', receipt, notes }),
    payment: (id) => call('GET', `/payments/${encodeURIComponent(id)}`),
    orderPayments: async (orderId) => (await call<{ items: RazorpayPayment[] }>('GET', `/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [],
    capture: (id, amount) => call('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: 'INR' }),
    refund: (paymentId, amount, notes) => call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, speed: 'normal', notes }),
    checkoutSignatureOk: (orderId, paymentId, signature) => same(hmac(secret, `${orderId}|${paymentId}`), signature),
    webhookSignatureOk: (rawBody, signature) => !!webhookSecret && same(hmac(webhookSecret, rawBody), signature),
  }
}

/** A note value Razorpay may send back as an empty array instead of an object. */
export const note = (notes: RazorpayPayment['notes'] | undefined, key: string) =>
  notes && !Array.isArray(notes) ? (notes[key] ?? '') : ''
