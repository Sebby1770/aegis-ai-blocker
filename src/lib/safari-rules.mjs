// WebKit's content blocker grammar is narrower than JavaScript RegExp.
// Match the entire host in a canonical HTTP(S) URL. A canonical URL always
// has a slash after the authority, even when the user typed just a hostname.
function rule(host, type) {
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = '^https?://([^/?#@]*@)?([^/:@?#]+\\.)?' + escaped + '\\.?(:[0-9]+)?/'
  return { trigger: { 'url-filter': pattern }, action: { type } }
}

export function safariRules(domains, allowed = []) {
  // An empty array cannot compile. This action affects only preceding rules
  // in this list, so by itself it neither blocks nor redirects requests.
  if (!domains.length && !allowed.length)
    return JSON.stringify(
      [
        {
          trigger: { 'url-filter': '.*' },
          action: { type: 'ignore-previous-rules' },
        },
      ],
      null,
      2,
    )
  return JSON.stringify(
    [
      ...domains.map((host) => rule(host, 'block')),
      ...allowed.map((host) => rule(host, 'ignore-previous-rules')),
    ],
    null,
    2,
  )
}
