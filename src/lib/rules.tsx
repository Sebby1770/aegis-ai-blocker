import { openDraft, type DraftStatus } from './draft-storage'
import { guest, resetKey } from './workspace'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getActiveServices, resolveRules, toValidDomain } from './blocklists'
import { matchPolicyId, policies, settingsForPolicy } from './policies'
import { createRulesHistory, editRules, redoRules, undoRules } from './rules-history'
import { RulesContext, type RulesContextValue } from './rules-context'
import {
  defaultSettings,
  parseSettings,
  serializeSettings,
  STORAGE_KEY,
  type RulesSettings,
} from './rules-storage'

export function RulesProvider({
  children,
  temporary = false,
}: {
  children: ReactNode
  temporary?: boolean
}) {
  const [storage] = useState(() =>
    guest || temporary ? null : openDraft(() => window.localStorage),
  )
  const [persisted, setPersisted] = useState<{ settings: RulesSettings; status: DraftStatus }>()
  const [history, setHistory] = useState(() => {
    const parsed = storage?.settings ?? defaultSettings()
    // Reconcile the stored policy label with the stored switches in case the
    // pack's policies changed since the settings were saved.
    return createRulesHistory({ ...parsed, activePolicyId: matchPolicyId(parsed) })
  })
  const settings = history.present
  const draftStatus = !storage
    ? 'saved'
    : persisted?.settings === settings
      ? persisted.status
      : 'saving'
  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0

  useEffect(() => {
    if (!storage) return
    let active = true
    let pending = true
    const save = () => {
      if (!active) return
      pending = false
      setPersisted({ settings, status: storage.save(settings) })
    }
    function persist() {
      // Serialize simultaneous writers in browsers with the Web Locks API.
      if (navigator.locks)
        void navigator.locks.request(STORAGE_KEY, save).catch(() => {
          if (active) setPersisted({ settings, status: 'unavailable' })
        })
      else save()
    }
    function onStorage(event: StorageEvent) {
      if (event.key === resetKey) {
        active = false
        location.replace('/app')
      } else if (event.key === STORAGE_KEY || event.key === null) persist()
    }
    // A navigation can discard a queued lock request. On exit only, fall back
    // to the same guarded write used in browsers without Web Locks.
    function flushPending() {
      if (pending) save()
    }
    window.addEventListener('pagehide', flushPending)
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', persist)
    persist()
    return () => {
      active = false
      window.removeEventListener('pagehide', flushPending)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', persist)
    }
  }, [storage, settings])

  const value = useMemo<RulesContextValue>(() => {
    const setSettings = (update: RulesSettings | ((current: RulesSettings) => RulesSettings)) =>
      setHistory((current) => editRules(current, update))

    const { blocked: activeDomains, allowed: activeAllowed } = resolveRules(settings)
    const activeServiceCount = getActiveServices(
      settings.enabledCategories,
      settings.strictMode,
    ).length

    // Any manual change re-derives the active policy: it becomes a named
    // policy if the switches match one, otherwise "custom".
    const reconcile = (next: RulesSettings): RulesSettings => ({
      ...next,
      activePolicyId: matchPolicyId(next),
    })

    return {
      ...settings,
      draftStatus,
      activeDomains,
      activeAllowed,
      activeServiceCount,
      canUndo,
      canRedo,
      undoEdit: () => setHistory(undoRules),
      redoEdit: () => setHistory(redoRules),
      replaceSettings: (next) => setSettings(reconcile(parseSettings(serializeSettings(next)))),
      // Reset is a privacy boundary, even when the draft already matches defaults.
      resetSettings: () => setHistory(createRulesHistory(reconcile(defaultSettings()))),
      toggleCategory: (id) =>
        setSettings((current) =>
          reconcile({
            ...current,
            enabledCategories: {
              ...current.enabledCategories,
              [id]: !current.enabledCategories[id],
            },
          }),
        ),
      setStrictMode: (strictMode) =>
        setSettings((current) => reconcile({ ...current, strictMode })),
      setExportFormat: (exportFormat) => setSettings((current) => ({ ...current, exportFormat })),
      applyPolicy: (policyId) =>
        setSettings((current) => {
          const policy = policies.find((entry) => entry.id === policyId)
          // Applying a policy resets categories/strict but keeps the user's
          // personal allow/block exceptions in place.
          return policy
            ? {
                ...settingsForPolicy(policy, current.exportFormat),
                allowDomains: current.allowDomains,
                blockDomains: current.blockDomains,
                mustWork: current.mustWork,
                mustBlock: current.mustBlock,
              }
            : current
        }),
      addException: (kind, domain) => {
        const normalized = toValidDomain(domain)
        if (!normalized) {
          return null
        }
        setSettings((current) => {
          if (kind === 'allow') {
            const allowDomains = current.allowDomains.includes(normalized)
              ? current.allowDomains
              : [...current.allowDomains, normalized]
            // Allow wins: drop it from the block list if present.
            const blockDomains = current.blockDomains.filter((entry) => entry !== normalized)
            return { ...current, allowDomains, blockDomains }
          }
          // A domain that's an allow exception can't also be custom-blocked.
          if (
            current.allowDomains.includes(normalized) ||
            current.blockDomains.includes(normalized)
          ) {
            return current
          }
          return { ...current, blockDomains: [...current.blockDomains, normalized] }
        })
        return normalized
      },
      removeException: (kind, domain) =>
        setSettings((current) =>
          kind === 'allow'
            ? { ...current, allowDomains: current.allowDomains.filter((entry) => entry !== domain) }
            : {
                ...current,
                blockDomains: current.blockDomains.filter((entry) => entry !== domain),
              },
        ),
    }
  }, [settings, canUndo, canRedo, draftStatus])

  return <RulesContext.Provider value={value}>{children}</RulesContext.Provider>
}
