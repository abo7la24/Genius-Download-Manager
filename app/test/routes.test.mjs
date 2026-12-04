import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { validProxy, validRules, ruleFor, routeFor } = createRequire(import.meta.url)('../main/routes.cjs')

const rule = (site, over = {}) => ({ site, connections: null, userAgent: '', proxy: '', ...over })

describe('rules for sites', () => {
  it('matches a site, or with *. everything under it, and nothing that only looks like it', () => {
    const rules = [rule('*.example.com'), rule('files.test')]
    expect(ruleFor('https://example.com/a', rules)).toBe(rules[0])
    expect(ruleFor('https://CDN.Example.com/a', rules)).toBe(rules[0])
    expect(ruleFor('http://files.test:8080/a', rules)).toBe(rules[1])
    expect(ruleFor('https://badexample.com/a', rules)).toBeUndefined()
    expect(ruleFor('https://x.files.test/a', rules)).toBeUndefined()
  })
  it('the rule wins over the general settings, "none" switches the proxy off', () => {
    const s = { max_connections: 8, proxy: 'http://p:1', site_rules: [rule('a.test', { connections: 2, userAgent: 'Me', proxy: 'none' })] }
    expect(routeFor('http://a.test/x', { 'user-agent': 'old', Cookie: 'c' }, s)).toEqual({ headers: { Cookie: 'c', 'User-Agent': 'Me' }, proxy: '', connections: 2 })
    expect(routeFor('http://b.test/x', {}, s)).toEqual({ headers: {}, proxy: 'http://p:1', connections: 8 })
  })
  it('refuses values that could smuggle in more than one proxy or header', () => {
    expect(validProxy('socks5://127.0.0.1:1080')).toBe(true)
    for (const bad of ['127.0.0.1:80', 'http://a:1,direct://', 'http://a:1;https=b:2', 'http://user:pw@a:1', 'ftp://a:1']) expect(validProxy(bad), bad).toBe(false)
    expect(validRules([rule('a.test', { userAgent: 'x\r\nCookie: y' })])).toBe(false)
    expect(validRules([rule('http://a.test')])).toBe(false)
    expect(validRules([rule('a.test', { connections: 99 })])).toBe(false)
    expect(validRules([rule('*.a.test', { connections: 4, proxy: 'none' })])).toBe(true)
  })
})
