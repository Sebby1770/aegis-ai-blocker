// Both clients use the URL standard for IDNs. Never let a pasted credential,
// malformed authority or IP turn into a broader domain exception.
export function canonicalHost(input, preserveWWW = true) {
  if (typeof input !== 'string') return null
  const value = input.trim()
  if (!value || value.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(value)) return null
  const text = value.replace(/^https?:\/\//i, '')
  const authority = text.split(/[/?#]/, 1)[0]
  if (!authority || /[@%\s]/.test(authority) || authority.endsWith(':')) return null
  try {
    const url = new URL('https://' + text)
    const host = url.hostname.replace(/\.$/, '')
    if (host.length > 253 || !host.includes('.') || /^\d+(\.\d+)*$/.test(host)) return null
    if (host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null
    if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(host.split('.').at(-1))) return null
    // Exceptions collapse one www alias. Reject ambiguous chains so a second
    // normalization at import cannot silently widen the approved scope.
    if (!preserveWWW && host.startsWith('www.www.')) return null
    const result = preserveWWW ? host : host.replace(/^www\./, '')
    return result.includes('.') ? result : null
  } catch {
    return null
  }
}
