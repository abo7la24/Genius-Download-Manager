import { test, expect, _electron as electron } from '@playwright/test'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A pretend proxy: it answers for a site that does not exist, and records what it was asked.
const DATA = Buffer.alloc(3 * 1024 * 1024, 7)
let proxy, address, tmp, app, win
const seen = []

test.beforeAll(async () => {
  proxy = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    if (!req.url.startsWith('http://files.example/')) { res.writeHead(404); return res.end() }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Number(m[2]) : DATA.length - 1
    res.writeHead(m ? 206 : 200, { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ETag: '"p"', ...(m && { 'Content-Range': `bytes ${start}-${end}/${DATA.length}` }) })
    res.end(DATA.subarray(start, end + 1))
  })
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
  address = `http://127.0.0.1:${proxy.address().port}`
})
test.afterAll(() => { proxy.closeAllConnections(); proxy.close() })

test.beforeEach(async () => {
  seen.length = 0
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gdm-net-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, GDM_USERDATA: path.join(tmp, 'data') } })
  win = await app.firstWindow()
})
test.afterEach(async () => {
  const p = app.process()
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {})
  if (p.exitCode === null) await new Promise((r) => p.once('exit', r))
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* temp */ }
})

test('N1 a proxy and a site rule set in Settings are used, with the cookies and ranges kept', async () => {
  await win.getByRole('button', { name: 'Settings' }).click()
  const dlg = win.getByRole('dialog', { name: 'Settings' })
  await dlg.getByRole('tab', { name: 'Network' }).click()
  await dlg.getByLabel('Proxy').fill(address)
  await dlg.getByRole('button', { name: 'Add a rule' }).click()
  const rule = dlg.getByRole('group', { name: 'Rule 1' })
  await rule.getByLabel('Site').fill('files.example')
  await rule.getByLabel('Connections').fill('2')
  await rule.getByLabel('User-Agent').fill('GDM test agent')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toHaveCount(0)

  await win.evaluate((saveDir) => window.swift.invoke('downloads:add', 'http://files.example/a.bin', { saveDir }), path.join(tmp, 'out'))
  await expect(win.getByRole('row', { name: /a\.bin/ })).toContainText('Done', { timeout: 30000 })
  expect(fs.readFileSync(path.join(tmp, 'out', 'a.bin')).equals(DATA)).toBe(true)
  const parts = seen.filter((r) => r.headers.range && r.headers.range !== 'bytes=0-0')
  expect(parts).toHaveLength(2)
  expect(seen.every((r) => r.headers['user-agent'] === 'GDM test agent')).toBe(true)

  // the cookies the browser add-on sends along must survive the proxy too
  seen.length = 0
  await app.evaluate(async ({ session }, proxyRules) => {
    const ses = session.fromPartition('cookie-check')
    await ses.setProxy({ proxyRules })
    await ses.fetch('http://files.example/c.bin', { headers: { Cookie: 'sid=1' } })
  }, address)
  expect(seen[0].headers.cookie).toBe('sid=1')
})

test('N2 a proxy that is not there fails with a clear message instead of going direct', async () => {
  await win.evaluate(() => window.swift.invoke('settings:set', 'proxy', 'http://127.0.0.1:1'))
  const error = await win.evaluate(() => window.swift.invoke('downloads:add', 'http://files.example/a.bin', {}).then(() => '', (e) => String(e)))
  expect(error).toContain('Could not reach the proxy.')
  expect(seen).toHaveLength(0)
})

test('N3 many links: each one becomes a download, the bad one stays with its reason', async () => {
  await win.evaluate((a) => window.swift.invoke('settings:set', 'proxy', a), address)
  await win.getByRole('menuitem', { name: 'Tasks' }).click()
  await win.getByRole('menuitem', { name: 'Add many links' }).click()
  const dlg = win.getByRole('dialog', { name: 'Add many links' })
  await dlg.getByLabel('Links, or any text that contains them').fill('http://files.example/one.bin\nhttp://other.example/missing\nhttp://files.example/two.bin')
  await dlg.getByLabel('Save to').fill(path.join(tmp, 'out'))
  await dlg.getByRole('button', { name: 'Start download' }).click()
  await expect(dlg.getByRole('alert')).toContainText('404')
  await expect(dlg.getByLabel('Links, or any text that contains them')).toHaveValue('http://other.example/missing')
  await dlg.getByRole('button', { name: 'Close' }).click()
  await expect(win.getByRole('row', { name: /one\.bin/ })).toContainText('Done', { timeout: 30000 })
  await expect(win.getByRole('row', { name: /two\.bin/ })).toContainText('Done', { timeout: 30000 })
})
