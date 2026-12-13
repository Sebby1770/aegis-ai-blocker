import type Stripe from 'stripe'
import { requireEnv } from './_lib/env.js'
import { guardRequest, readRawBody, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { assessCheckoutSession } from './_lib/stripe-events.js'
import { supabaseAdmin } from './_lib/supabase.js'
import { stripeClient } from './_lib/stripe.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'

function objectId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : (value?.id ?? null)
}

// Persist only the fields required to reconcile the payment. No raw Stripe
// event, email address, card data, or other customer details enter the log.
async function transition(event: Stripe.Event, stripe: Stripe) {
  const ignored = { action: 'ignored' }
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object
      if (session.metadata?.product !== 'aegis_ai_blocker_lifetime') return ignored
      const decision = assessCheckoutSession(session)
      if (!decision.fulfill) {
        return decision.reason === 'zero_amount' ? { action: 'zero_amount', session: session.id } : ignored
      }
      const intent = objectId(session.payment_intent)
      if (!intent || (session.metadata.user_id && session.metadata.user_id !== decision.userId)) {
        throw new Error('invalid_payment_identity')
      }
      // Verify the current charge for live grants even when reversal webhooks
      // are delayed. Test-mode synthetic deliveries use the signed event.
      if (event.livemode) {
        const payment = await stripe.paymentIntents.retrieve(intent, { expand: ['latest_charge'] })
        const charge = payment.latest_charge
        if (
          payment.status !== 'succeeded' ||
          !charge ||
          typeof charge === 'string' ||
          payment.metadata.product !== session.metadata.product ||
          payment.metadata.user_id !== decision.userId
        ) {
          throw new Error('payment_unconfirmed')
        }
        if (charge.refunded || charge.amount_refunded > 0 || charge.disputed) {
          return { action: charge.disputed ? 'revoked' : 'refunded', session: session.id, intent }
        }
      }
      return {
        action: 'active',
        session: session.id,
        intent,
        userId: decision.userId,
        customer: objectId(session.customer),
        created: session.created,
        amount: session.amount_total,
        currency: session.currency,
      }
    }
    case 'charge.refunded':
    case 'charge.dispute.created': {
      const record = event.data.object
      let intent = objectId(record.payment_intent)
      if (!intent && event.type === 'charge.dispute.created') {
        const chargeId = objectId(event.data.object.charge)
        if (chargeId) intent = objectId((await stripe.charges.retrieve(chargeId)).payment_intent)
      }
      if (!intent) return ignored
      // Reconcile pre-migration licenses that only have a checkout reference.
      const sessions = await stripe.checkout.sessions.list({ payment_intent: intent, limit: 1 })
      return {
        action: event.type === 'charge.refunded' ? 'refunded' : 'revoked',
        intent,
        session: sessions.data[0]?.id ?? null,
      }
    }
    default:
      return ignored
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!(await guardRequest(req, res, { method: 'POST', enforceOrigin: false }))) return
  const signature = req.headers['stripe-signature']
  if (!signature || Array.isArray(signature)) return sendError(res, 400, 'missing_signature')

  try {
    const stripe = stripeClient()
    const secret = requireEnv('STRIPE_WEBHOOK_SECRET')
    let event
    try {
      event = stripe.webhooks.constructEvent(await readRawBody(req), signature, secret)
    } catch {
      return sendError(res, 400, 'invalid_signature')
    }

    const { data, error } = await supabaseAdmin().rpc('apply_payment_event', {
      p_id: event.id,
      p_type: event.type,
      p_change: await transition(event, stripe),
    })
    if (error || typeof data !== 'boolean') throw new Error('transaction_failed')
    logEvent('info', 'stripe_webhook_processed', { type: event.type, requestId: requestId(res) })
    return res.status(200).json({ received: true, ...(!data && { duplicate: true }) })
  } catch {
    logEvent('error', 'stripe_webhook_failed', { requestId: requestId(res) })
    return sendError(res, 503, 'webhook_unavailable')
  }
}
