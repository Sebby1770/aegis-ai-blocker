import { canonicalHost, rulePack } from './blocklists'
import { catalog, compileImpact, type Requirement } from './impact'
import { addRequirements, presetDraft, reviewDraft, transferProblem } from './guided-setup'
import { comparePolicy } from './compare-policy'
import type { RulesSettings } from './rules-storage'
import { policies } from './policies'

export const MAX_LAB_BYTES = 256 * 1024
export const MAX_LAB_SITES = 500
export type Goal = 'allow' | 'block' | 'check'
export type Site = { host: string; goal: Goal }
export const targets = [
  'browser',
  'desktop',
  'safari',
  'hosts',
  'adguard',
  'dnsmasq',
  'plain',
] as const
export const targetLabels = {
  browser: 'Browser',
  desktop: 'Desktop',
  safari: 'Safari',
  hosts: 'Hosts file',
  adguard: 'AdGuard',
  dnsmasq: 'dnsmasq',
  plain: 'Plain list',
}
export const samples = {
  Developer:
    'api.openai.com,allow\nchatgpt.com,block\ndocs.openai.com,check\ncursor.com,allow\nclaude.ai,block\ndeveloper.mozilla.org,allow',
  Classroom:
    'chatgpt.com,block\nclaude.ai,block\ngemini.google.com,block\nclassroom.google.com,allow\nbing.com,allow\napi.anthropic.com,block',
  'Design studio':
    'midjourney.com,allow\nrunwayml.com,allow\nadobe.com,allow\nchatgpt.com,block\nperplexity.ai,block\napi.openai.com,check',
}

// A small, deliberately narrow CSV dialect. Accept a single domain column or
// site + goal. Reject ambiguous lines instead of skipping or guessing intent.
function fields(line: string) {
  const parts: string[] = []
  let value = '',
    quoted = false,
    ended = false
  for (const char of line) {
    if (quoted) {
      if (char === '"') {
        quoted = false
        ended = true
      } else if (char === '\t') return
      else value += char
    } else if (char === ',' || char === '\t') {
      if (parts.length) return
      parts.push(value.trim())
      value = ''
      ended = false
    } else if (ended) {
      if (char !== ' ') return
    } else if (char === '"') {
      if (value.trim()) return
      value = ''
      quoted = true
    } else value += char
  }
  if (quoted) return
  parts.push(value.trim())
  return parts
}
export function readSites(raw: string) {
  if (new TextEncoder().encode(raw).byteLength > MAX_LAB_BYTES)
    throw Error('Choose a list up to 256 KB.')
  const rows = new Map<string, Goal>()
  let duplicates = 0,
    seen = false
  for (const [i, rawLine] of raw
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .entries()) {
    const line = rawLine
    if (!line.trim()) continue
    if (line.length > 2070) throw Error('Line ' + (i + 1) + ' is too long.')
    const match = fields(line)
    if (!match)
      throw Error(
        'Line ' + (i + 1) + ' needs one site and an optional goal. Quote URLs containing commas.',
      )
    const value = match[0]!
    const intent = (match[1] ?? '').toLowerCase()
    if (
      !seen &&
      /^(site|host|hostname|domain|url)$/i.test(value) &&
      (!intent || intent === 'goal')
    ) {
      seen = true
      continue
    }
    seen = true
    const host = canonicalHost(value)
    if (!host)
      throw Error(
        'Line ' + (i + 1) + ' needs a valid domain or HTTP(S) address without credentials.',
      )
    const goal = intent || 'check'
    if (goal !== 'allow' && goal !== 'block' && goal !== 'check')
      throw Error('Line ' + (i + 1) + ' needs allow, block or check in the goal column.')
    const previous = rows.get(host)
    if (previous) {
      duplicates++
      if (previous !== 'check' && goal !== 'check' && goal !== previous)
        throw Error('Line ' + (i + 1) + ' conflicts with an earlier goal for the same site.')
    }
    rows.set(host, goal === 'check' && previous ? previous : goal)
    if (rows.size > MAX_LAB_SITES) throw Error('Review up to 500 distinct sites at a time.')
  }
  if (!rows.size) throw Error('Add at least one site, or use an example.')
  return { sites: Array.from(rows, ([host, goal]) => ({ host, goal })), duplicates }
}

// Hosts have been canonicalized. Never write URL paths, user-provided columns
// or spreadsheet formulas into the reusable input file.
export function siteCSV(sites: Site[]) {
  return (
    'site,goal\r\n' +
    sites
      .map(({ host, goal }) => {
        if (canonicalHost(host) !== host || !['check', 'allow', 'block'].includes(goal))
          throw Error('Invalid site or goal.')
        return host + ',' + goal + '\r\n'
      })
      .join('')
  )
}
const known = new Map(catalog.map((item) => [item.host, item]))
export function analyzeSites(settings: RulesSettings, sites: Site[]) {
  const model = compileImpact(settings)
  const rows = sites.map(({ host, goal }) => {
    const traces = targets.map((target) => model.trace(host, target))
    const [browser, desktop, safari] = traces
    const item =
      known.get(host) ?? known.get(browser!.rule) ?? known.get(host.replace(/^www\./, ''))
    const difference = browser!.blocked !== desktop!.blocked
    const conflict =
      goal !== 'check' &&
      [browser!, desktop!, safari!].some((t) => t.blocked !== (goal === 'block'))
    return { host, goal, service: item?.service, risk: item?.risk, traces, difference, conflict }
  })
  const counts = targets.map((target, i) => {
    const unavailable = rows.filter((r) => r.traces[i]!.unsupported).length
    const blocked = rows.filter((r) => !r.traces[i]!.unsupported && r.traces[i]!.blocked).length
    const conflicts = rows.filter(
      ({ goal, traces }) =>
        goal !== 'check' && !traces[i]!.unsupported && traces[i]!.blocked !== (goal === 'block'),
    ).length
    return { target, blocked, allowed: rows.length - blocked - unavailable, unavailable, conflicts }
  })
  return {
    rows,
    counts,
    different: rows.filter((r) => r.difference).length,
    conflicts: rows.filter((r) => r.conflict).length,
    goals: rows.filter((r) => r.goal !== 'check').length,
  }
}
export function labReport(analysis: ReturnType<typeof analyzeSites>) {
  const { counts, rows, goals, different } = analysis
  return {
    kind: 'aegis-site-summary',
    version: 1,
    pack: rulePack.version,
    sites: rows.length,
    goals,
    browserDesktopDifferences: different,
    targets: counts,
    evidence:
      'Predictions for this selection only. Unavailable results are excluded from allow, block and conflict counts. No sites were visited or apps inspected.',
  }
}

export function policiesForSites(base: RulesSettings, sites: Site[]) {
  const lines: Record<Requirement, string> = {
    mustWork: sites
      .filter((s) => s.goal === 'allow')
      .map((s) => s.host)
      .join('\n'),
    mustBlock: sites
      .filter((s) => s.goal === 'block')
      .map((s) => s.host)
      .join('\n'),
  }
  const draft = addRequirements(base, lines)
  const ids = new Set([base.activePolicyId, ...policies.map((p) => p.id)])
  return Array.from(ids, (id) => {
    const candidate = presetDraft(draft, id)
    const { model, conflicts, proposed, revised, canResolve } = reviewDraft(candidate, 'both')
    const settings = canResolve ? proposed : candidate
    const result = canResolve ? revised : model
    const problem =
      transferProblem(settings, 'browser', result.blocked.length) ||
      transferProblem(settings, 'desktop', result.desktop.size)
    const fixes = canResolve
      ? settings.allowDomains.length +
        settings.blockDomains.length -
        base.allowDomains.length -
        base.blockDomains.length
      : 0
    const failed = [...new Set(conflicts.map((c) => c.host))]
    return {
      id,
      name: policies.find((p) => p.id === id)?.name ?? 'Custom policy',
      settings,
      fixes,
      failed,
      problem,
      ready: !problem && (canResolve || !conflicts.length),
      coverage: result.blocked.length,
    }
  })
}
export function labReview(base: RulesSettings, sites: Site[], id: string) {
  const candidate = policiesForSites(base, sites).find((p) => p.id === id)
  if (!candidate?.ready) throw Error('Choose a policy that meets every check in both apps.')
  const diff = comparePolicy(
    base,
    candidate.settings,
    sites.map((s) => s.host),
  )
  if (!diff.plans.every((p) => p.ready)) throw Error('Review all site checks before saving.')
  return diff
}
