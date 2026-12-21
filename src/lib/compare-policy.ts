import { rulePack } from './blocklists'
import { apps, devicePlan } from './device-checks'
import { addRequirements, compareDrafts } from './guided-setup'
import { catalog } from './impact'
import type { RulesSettings } from './rules-storage'

export function comparePolicy(
  base: RulesSettings,
  incoming: RulesSettings,
  extraHosts: string[] = [],
) {
  const settings = addRequirements(incoming, {
    mustWork: base.mustWork?.join('\n') ?? '',
    mustBlock: base.mustBlock?.join('\n') ?? '',
  })
  const changes = new Map<string, { browser?: boolean; desktop?: boolean }>()
  for (const app of apps) {
    const diff = compareDrafts(base, settings, app, extraHosts)
    for (const group of ['added', 'removed'] as const) {
      for (const host of diff[group])
        changes.set(host, { ...changes.get(host), [app]: group === 'added' })
    }
  }
  const rows = Array.from(changes, ([host, diff]) => {
    const item = catalog.find((c) => c.host === host || 'www.' + c.host === host)
    return { host, ...diff, service: item?.service, risk: item?.risk }
  }).sort(
    (a, b) => Number(b.risk === 'high') - Number(a.risk === 'high') || a.host.localeCompare(b.host),
  )
  const categories = rulePack.categories.filter(
    (c) => base.enabledCategories[c.id] !== settings.enabledCategories[c.id],
  )
  const plans = devicePlan(settings)
  const exceptions = (['allowDomains', 'blockDomains'] as const).flatMap((field) => {
    const before = new Set(base[field]),
      after = new Set(settings[field])
    const rule = field === 'allowDomains' ? 'allow' : 'block'
    return [
      ...base[field].filter((h) => !after.has(h)).map((host) => ({ host, rule, added: false })),
      ...settings[field].filter((h) => !before.has(h)).map((host) => ({ host, rule, added: true })),
    ]
  })
  const checks = (['mustWork', 'mustBlock'] as const).flatMap((field) => {
    const before = new Set(base[field])
    return settings[field].filter((h) => !before.has(h)).map((host) => ({ host, field }))
  })
  // The extension allocates allow rule IDs in list order. A pure reorder
  // changes the readback fingerprint even when reachability stays the same.
  const allowOrderChanged =
    !exceptions.some((change) => change.rule === 'allow') &&
    base.allowDomains.some((host, index) => host !== settings.allowDomains[index])
  const changed = !!(
    allowOrderChanged ||
    exceptions.length ||
    categories.length ||
    checks.length ||
    base.activePolicyId !== settings.activePolicyId ||
    base.strictMode !== settings.strictMode ||
    base.exportFormat !== settings.exportFormat
  )
  return { settings, rows, categories, exceptions, checks, allowOrderChanged, changed, plans }
}
