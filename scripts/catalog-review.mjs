import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { canonicalHost } from '../extension/hostname.js'
import { inspectPolicy } from '../extension/enforce.js'
import { LIMITS } from '../extension/pack-validate.js'
import baseline from '../rules/baseline-2026-06-11.json' with { type: 'json' }

// The frozen verdict matrix predates service-level risk metadata. Preserve
// these historical classifications so a relabelled service is visible too.
const historicalHigh = new Set(['copilot.microsoft.com', 'bing.com', 'edgeservices.bing.com'])
const historicalStrict = new Set([
  'grammarly.com', 'app.grammarly.com', 'sourcegraph.com', 'aiplatform.googleapis.com',
  'huggingface.co', 'api-inference.huggingface.co', 'ollama.com', 'lmstudio.ai',
])
const day = 86400000
const iso = time => new Date(time).toISOString().slice(0, 10)
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && iso(Date.parse(value)) === value
}

export function reviewCatalog(catalog, today = iso(Date.now())) {
  if (!validDate(today)) throw new Error('Invalid catalog review date')
  const report = {
    date: today, baseline: baseline.version, version: catalog.version,
    added: [], removed: [], changed: [], inherited: [], newRisks: [],
    overdue: [], services: [], errors: [],
  }
  const error = message => report.errors.push(message)
  const hosts = new Map()
  const known = new Map(baseline.hosts.map((host, i) => [host, i]))
  const categories = new Set()
  const services = []
  for (const category of catalog.categories) {
    if (!/^[a-z0-9-]{1,40}$/.test(category.id) || categories.has(category.id)) error('Invalid or duplicate category ' + category.id)
    categories.add(category.id)
    for (const service of category.services) {
      const entry = { ...service, category: category.id }
      services.push(entry)
      if (!Array.isArray(service.domains) || !service.domains.length || service.domains.length > LIMITS.maxDomainsPerService) {
        error('Check the domain count for ' + service.name)
        continue
      }
      if (!['low', 'medium', 'high'].includes(service.breakageRisk)) error('Invalid risk for ' + service.name)
      if (!validDate(service.verified) || service.verified > today) error('Invalid or future verification date for ' + service.name)
      for (const domain of service.domains) {
        if (!domain || canonicalHost(domain) !== domain) error('Unsafe or non-canonical hostname ' + JSON.stringify(domain))
        else if (hosts.has(domain)) error('Duplicate hostname ' + domain)
        else hosts.set(domain, entry)
      }
    }
  }
  if (!hosts.size || !catalog.policies.length || hosts.size > LIMITS.maxTotalDomains ||
      services.length > LIMITS.maxServices || catalog.policies.length > LIMITS.maxPolicies) error('Catalog outside extension limits')
  const ids = new Set()
  for (const policy of catalog.policies) {
    if (!/^[a-z0-9-]{1,60}$/.test(policy.id) || ids.has(policy.id) || typeof policy.strict !== 'boolean' ||
        !Array.isArray(policy.block) || policy.block.some(key => !categories.has(key))) error('Invalid or duplicate policy ' + policy.id)
    ids.add(policy.id)
  }
  if (report.errors.length) return report
  report.added = [...hosts.keys()].filter(host => !known.has(host))
  report.removed = baseline.hosts.filter(host => !hosts.has(host))
  report.addedPolicies = [...ids].filter(id => !Object.hasOwn(baseline.presets, id))
  report.removedPolicies = Object.keys(baseline.presets).filter(id => !ids.has(id))
  const risks = new Map()
  const sensitive = new Set()
  function risk(host, reason) {
    if (!risks.has(host)) risks.set(host, new Set())
    risks.get(host).add(reason)
  }
  for (const [host, service] of hosts) {
    if (service.breakageRisk === 'high' && !historicalHigh.has(host)) risk(host, 'new high risk')
    if (service.strictOnly && !historicalStrict.has(host)) risk(host, 'new strict-only rule')
    if (!service.strictOnly && historicalStrict.has(host)) risk(host, 'strict-only rule broadened')
    if (service.breakageRisk !== 'high' && historicalHigh.has(host)) risk(host, 'high risk classification lowered')
    for (const child of hosts.keys()) {
      if (!child.endsWith('.' + host)) continue
      if (!known.has(host)) risk(host, 'new parent of ' + child)
      if (hosts.get(child).category !== service.category) sensitive.add(service)
    }
  }
  const pack = { services, policies: catalog.policies }
  for (const policy of catalog.policies) {
    const old = baseline.presets[policy.id]
    const { trace, resolved } = inspectPolicy(pack, { activePolicyId: policy.id })
    const exact = new Set(resolved.blocked.flatMap(host => [host, 'www.' + host]))
    for (const host of hosts.keys()) {
      const idx = known.get(host)
      const before = old && idx !== undefined ? { browser: old.browser[idx], desktop: old.desktop[idx] === '1' } : null
      const result = trace(host)
      const after = { browser: result.match ?? null, desktop: exact.has(host) }
      if (before && (before.browser !== after.browser || before.desktop !== after.desktop)) {
        report.changed.push({ policy: policy.id, host, before, after })
        if ((!before.browser && after.browser) || (!before.desktop && after.desktop)) risk(after.browser ?? host, 'new block in ' + policy.id)
      }
      if (result.inherited && before?.browser !== result.match) {
        report.inherited.push({ policy: policy.id, host, parent: result.match })
        risk(result.match, 'new inherited match for ' + host)
      }
    }
  }
  for (const service of services) {
    const interval = sensitive.has(service) || service.breakageRisk === 'high' ? 14 : 90
    const due = iso(Date.parse(service.verified) + interval * day)
    const record = { name: service.name, category: service.category, risk: service.breakageRisk,
      owner: service.owner ?? null, source: service.source ?? null, verified: service.verified, interval, due }
    report.services.push(record)
    if (due <= today) report.overdue.push(record)
    const reasons = service.domains.flatMap(host => risks.has(host) ? [{ host, reasons: [...risks.get(host)] }] : [])
    if (!reasons.length) continue
    const reviewed = due > today && typeof service.owner === 'string' && !!service.owner.trim() &&
      typeof service.note === 'string' && !!service.note.trim() && typeof service.source === 'string' &&
      URL.canParse(service.source) && new URL(service.source).protocol === 'https:'
    report.newRisks.push({ name: service.name, reasons, reviewed })
    if (!reviewed) error(service.name + ' needs a current verification date, owner, HTTPS source and scope note')
  }
  return report
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const root = new URL('../', import.meta.url)
  const catalog = JSON.parse(await readFile(new URL('src/data/ai-services.json', root), 'utf8'))
  const report = reviewCatalog(catalog)
  await mkdir(new URL('output/proof/', root), { recursive: true })
  await writeFile(new URL('output/proof/catalog-review.json', root), JSON.stringify(report, null, 2) + '\n')
  console.log('Catalog', report.version, 'against', report.baseline,
    '· added', report.added.length, '· removed', report.removed.length,
    '· changed verdicts', report.changed.length, '· newly inherited', report.inherited.length)
  for (const key of ['added', 'removed', 'addedPolicies', 'removedPolicies', 'changed', 'inherited', 'newRisks']) {
    for (const entry of report[key] ?? []) console.log(key, JSON.stringify(entry))
  }
  console.log('Overdue reviews', report.overdue.length, '· see output/proof/catalog-review.json')
  for (const row of report.overdue.filter(service => service.interval === 14)) console.warn('Priority review due', row.due, row.name)
  for (const message of report.errors) console.error(message)
  if (report.errors.length) process.exitCode = 1
}
