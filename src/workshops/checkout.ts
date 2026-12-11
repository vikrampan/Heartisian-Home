// Razorpay's checkout window, showing UPI and cards only, loaded only when someone is about to pay.
// The order comes from our server; what checkout returns goes back to our server, which checks it with Razorpay.

export interface Order {
  key: string
  order_id: string
  amount: number
  currency: string
  name: string
  description: string
  image: string
  prefill: { name: string; email: string; contact: string }
  notes: Record<string, string>
}

export interface Paid {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}

interface Checkout {
  open(): void
  on(event: 'payment.failed', handler: (response: { error?: { description?: string } }) => void): void
}

declare global {
  interface Window {
    Razorpay?: new (options: object) => Checkout
  }
}

let script: Promise<void> | null = null

function load() {
  script ??= new Promise<void>((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = 'https://checkout.razorpay.com/v1/checkout.js'
    tag.async = true
    tag.onload = () => resolve()
    tag.onerror = () => {
      script = null
      tag.remove()
      reject(new Error('The payment window did not load. Please check your connection and try again.'))
    }
    document.head.appendChild(tag)
  })
  return script
}

export async function openCheckout(order: Order, on: { paid(response: Paid): void; failed(message: string): void; closed(): void }) {
  await load()
  if (!window.Razorpay) throw new Error('The payment window did not load. Please reload the page and try again.')
  const checkout = new window.Razorpay({
    ...order,
    theme: { color: '#9f5738' },
    handler: on.paid,
    modal: { ondismiss: on.closed, confirm_close: true },
    // UPI and cards only: Razorpay's own layout (on a computer it shows the UPI QR straight away), with every other way to
    // pay hidden
    config: {
      display: {
        hide: ['netbanking', 'wallet', 'emi', 'cardless_emi', 'paylater', 'app'].map((method) => ({ method })),
        sequence: ['upi', 'card'],
        preferences: { show_default_blocks: true },
      },
    },
  })
  checkout.on('payment.failed', (response) => on.failed(response.error?.description || 'The payment did not go through. You have not been charged.'))
  checkout.open()
}
