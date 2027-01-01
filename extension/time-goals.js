import { canonicalHost } from './hostname.js'

export const MAX_TIME_SITES = 20

// These goals live only in the dialog. Unlike permanent exceptions they
// preserve www and test one hostname, including any inherited rule.
export function timeGoals(allow, block) {
  const sites = new Map()
  for (const [text, blocked] of [[allow, false], [block, true]]) {
    const field = blocked ? 'Keep blocked' : 'Keep available'
    for (const [index, line] of text.split('\n').entries()) {
      if (!line.trim()) continue
      const host = canonicalHost(line)
      if (!host) throw Error(field + ' · Check line ' + (index + 1) + '. Enter one site per line.')
      if (sites.has(host) && sites.get(host) !== blocked)
        throw Error('A site appears in both lists. Choose one goal for each site.')
      sites.set(host, blocked)
      if (sites.size > MAX_TIME_SITES) throw Error('Enter up to ' + MAX_TIME_SITES + ' different sites in total.')
    }
  }
  if (!sites.size) throw Error('Enter a site in either list to find matching times.')
  return Array.from(sites, ([host, blocked]) => ({ host, blocked }))
}
