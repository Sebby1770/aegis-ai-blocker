import { expect, it } from 'vitest'
import { rulePack } from '../lib/blocklists'
import { desktopReceipt } from './receipt'
import type { DesktopStatus } from './types'

const status: DesktopStatus = {
  platform: 'darwin',
  version: '2.4.0',
  enabled: true,
  revision: '4'.repeat(64),
  domains: ['work.example', 'a.example', 'work.example'],
}

it('uses a stable digest of sorted unique desktop entries with no identifying fields', async () => {
  const proof = await desktopReceipt(status)
  expect(proof).toEqual({
    target: 'desktop',
    kind: 'readback',
    packVersion: rulePack.version,
    checkedAt: new Date(proof.checkedAt).toISOString(),
    digest: '5454310c8862c807fb16062ee028fcb9d4db4229523e037ec71d014b0a723f68',
  })
  expect(JSON.stringify(proof)).not.toMatch(/example|darwin|revision/)
  expect(status.domains).toEqual(['work.example', 'a.example', 'work.example'])
})

it('describes a confirmed removal using the empty-list digest', async () => {
  expect((await desktopReceipt({ ...status, domains: [], enabled: false })).digest).toBe(
    '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
  )
})

it.each([
  { demo: true },
  { unavailable: true },
  { error: 'stale' },
  { revision: undefined },
  { revision: 'bad' },
  { domains: ['https://work.example/private'] },
  { enabled: false },
  { domains: [] },
])('refuses an unverified readback %o', async (change) => {
  await expect(desktopReceipt({ ...status, ...change })).rejects.toThrow(/readback/)
})
