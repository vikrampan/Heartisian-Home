import { handle } from './_lib/core.js'
import { prodDeps } from './_lib/prod.js'

// Razorpay's webhook: payments and refunds, straight from Razorpay (see razorpay() in _lib/core.ts).
export const POST = (req: Request) => handle('razorpay', req, prodDeps)
