import { createHmac, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import handler from '../stripe-webhook.js'
import { testHandler } from './test-handler.js'

const { rpc, retrieve, list } = vi.hoisted(() => ({ rpc: vi.fn(), retrieve: vi.fn(), list: vi.fn() }))
vi.mock('./supabase.js', () => ({ supabaseAdmin: () => ({ rpc }) }))
vi.mock('./stripe.js', async () => {
  const { default: Stripe } = await import('stripe')
  const client = new Stripe('unit-test-only')
  return {
    stripeClient: () => ({
      webhooks: client.webhooks,
      checkout: { sessions: { list } },
      paymentIntents: { retrieve },
    }),
  }
})
const request = testHandler(handler, 'stripe-webhook')
const secret = randomUUID()
const user = randomUUID()
const metadata = { product: 'aegis_ai_blocker_lifetime', user_id: user }
const checkout = {
  id: 'cs_one',
  client_reference_id: user,
  amount_total: 100,
  payment_status: 'paid',
  payment_intent: 'pi_one',
  created: 100,
  metadata,
  customer_email: 'person@example.com',
}
function delivery(type: string, object: unknown, key: string = secret, livemode = false) {
  const body = JSON.stringify({ id: 'evt_one', type, data: { object }, livemode })
  const at = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', key)
    .update(at + '.' + body)
    .digest('hex')
  return request({ method: 'POST', headers: { 'stripe-signature': 't=' + at + ',v1=' + signature }, body })
}
beforeEach(() => {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  rpc.mockReset().mockResolvedValue({ data: true })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('validates exact webhook bytes before making a single transactional call, including async payments', async () => {
  expect((await delivery('checkout.session.completed', checkout, 'wrong')).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
  for (const type of ['checkout.session.completed', 'checkout.session.async_payment_succeeded']) {
    expect((await delivery(type, checkout)).status).toBe(200)
    expect(rpc).toHaveBeenLastCalledWith('apply_payment_event', {
      p_id: 'evt_one',
      p_type: type,
      p_change: expect.objectContaining({ action: 'active', userId: user, intent: 'pi_one' }),
    })
  }
  expect(JSON.stringify(rpc.mock.calls)).not.toContain('person@example.com')
  rpc.mockResolvedValueOnce({ data: false })
  expect(await (await delivery('checkout.session.completed', checkout)).json()).toEqual({
    received: true,
    duplicate: true,
  })
})

it('reconciles live payment state and never grants a reversed, unrelated, unpaid or free checkout', async () => {
  retrieve.mockResolvedValueOnce({ status: 'succeeded', latest_charge: { amount_refunded: 100 }, metadata })
  expect((await delivery('checkout.session.completed', checkout, secret, true)).status).toBe(200)
  expect(rpc.mock.lastCall?.[1].p_change.action).toBe('refunded')
  for (const override of [{ metadata: {} }, { payment_status: 'unpaid' }, { amount_total: 0 }]) {
    await delivery('checkout.session.completed', { ...checkout, ...override })
    expect(rpc.mock.lastCall?.[1].p_change.action).not.toBe('active')
  }
})

it('reconciles legacy checkout references and returns retriable errors on interruption', async () => {
  list.mockResolvedValue({ data: [{ id: 'cs_old' }] })
  for (const [type, action] of [
    ['charge.refunded', 'refunded'],
    ['charge.dispute.created', 'revoked'],
  ]) {
    expect((await delivery(type, { payment_intent: 'pi_one' })).status).toBe(200)
    expect(rpc.mock.lastCall?.[1].p_change).toEqual({ action, session: 'cs_old', intent: 'pi_one' })
  }
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'private' } })
  expect((await delivery('checkout.session.completed', checkout)).status).toBe(503)
})
