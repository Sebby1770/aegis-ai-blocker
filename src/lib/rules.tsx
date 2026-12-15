import { guest, resetKey } from './workspace'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getActiveServices, resolveRules, toValidDomain } from './blocklists'
import { matchPolicyId, policies, settingsForPolicy } from './policies'
import { createRulesHistory, editRules, redoRules, undoRules } from './rules-history'
import { RulesContext, type RulesContextValue } from './rules-context'
import {
  defaultSettings,
  loadSettings,
  parseSettings,
  serializeSettings,
  STORAGE_KEY,
  type RulesSettings,
} from './rules-storage'

export function RulesProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState(() => {
    const parsed = loadSettings(() => (guest ? null : window.localStorage.getItem(STORAGE_KEY)))
    // Reconcile the stored policy label with the stored switches in case the
    // pack's policies changed since the settings were saved.
    return createRulesHistory({ ...parsed, activePolicyId: matchPolicyId(parsed) })
  })
  const settings = history.present
  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0

  useEffect(() => {
    if (guest) return
    function onReset(event: StorageEvent) {
      if (event.key === resetKey) location.replace('/app')
    }
    window.addEventListener('storage', onReset)
    return () => window.removeEventListener('storage', onReset)
  }, [])

  // Persisting to localStorage keeps the user's chosen policy across visits —
  // the dashboard remembers what they configured.
  useEffect(() => {
    if (guest) return
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeSettings(settings))
    } catch {
      // Storage can be full or blocked (private browsing); settings simply
      // become session-only.
    }
  }, [settings])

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
  }, [settings, canUndo, canRedo])

  return <RulesContext.Provider value={value}>{children}</RulesContext.Provider>
}
