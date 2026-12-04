// How to reach one address: the general settings, or the rule of its site (connections, User-Agent, proxy).

// http, https and socks addresses with a port; no user name or password. Nothing that would add a second rule.
const validProxy = (v) => typeof v === 'string' && v.length < 200 && /^(https?|socks4|socks5):\/\/[a-z0-9.\-[\]:]+:\d{1,5}\/?$/i.test(v)

function validRules(rules) {
  return Array.isArray(rules) && rules.length <= 50 && rules.every((r) => r && typeof r === 'object'
    && typeof r.site === 'string' && r.site.length <= 253 && /^(\*\.)?[a-z0-9.-]+$/i.test(r.site)
    && (r.connections === null || (Number.isInteger(r.connections) && r.connections >= 1 && r.connections <= 32))
    && typeof r.userAgent === 'string' && r.userAgent.length <= 300 && /^[\x20-\x7e]*$/.test(r.userAgent) // a line break would add a header
    && (r.proxy === '' || r.proxy === 'none' || validProxy(r.proxy)))
}

// "*.example.com" is example.com and everything under it. The first rule that matches counts.
function ruleFor(url, rules = []) {
  let host
  try { host = new URL(url).hostname.toLowerCase() } catch { return undefined }
  return rules.find(({ site }) => {
    const s = site.toLowerCase()
    return s.startsWith('*.') ? host === s.slice(2) || host.endsWith(s.slice(1)) : host === s
  })
}

function routeFor(url, headers, settings) {
  const rule = ruleFor(url, settings.site_rules)
  let out = headers || {}
  if (rule?.userAgent) {
    out = Object.fromEntries(Object.entries(out).filter(([k]) => k.toLowerCase() !== 'user-agent'))
    out['User-Agent'] = rule.userAgent
  }
  return {
    headers: out,
    proxy: rule?.proxy === 'none' ? '' : rule?.proxy || settings.proxy || '',
    connections: rule?.connections || settings.max_connections,
  }
}

module.exports = { validProxy, validRules, ruleFor, routeFor }
