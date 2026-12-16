import { expect, it } from 'vitest'
import { openDraft } from './draft-storage'
import { defaultSettings } from './rules-storage'

it('detects a later write before storage event delivery, even after a clear', () => {
  let value: string | null = null
  const store = () => ({
    getItem: () => value,
    setItem: (_: string, next: string) => {
      value = next
    },
  })
  const first = openDraft(store)
  const second = openDraft(store)
  const a = { ...first.settings, mustWork: ['a.example'] }
  const b = { ...second.settings, mustWork: ['b.example'] }
  expect(first.save(a)).toBe('saved')
  expect(second.save(b)).toBe('conflict')
  expect(value).toBe(JSON.stringify(a))
  expect(second.save(a)).toBe('saved')
  expect(second.save(b)).toBe('saved')
  expect(first.save(a)).toBe('conflict')
  value = null
  expect(first.save(a)).toBe('conflict')
  expect(value).toBeNull()
})

it('keeps inaccessible drafts intact and retries failed writes', () => {
  let unavailable = true
  let value: string | null = JSON.stringify({ ...defaultSettings(), strictMode: true })
  const store = openDraft(() => {
    if (unavailable) throw Error('blocked')
    return {
      getItem: () => value,
      setItem: (_: string, next: string) => {
        value = next
      },
    }
  })
  expect(store.save(store.settings)).toBe('unavailable')
  unavailable = false
  expect(store.save(store.settings)).toBe('conflict')
  expect(value).toContain('"strictMode":true')
  value = null
  expect(store.save(store.settings)).toBe('saved')
})
