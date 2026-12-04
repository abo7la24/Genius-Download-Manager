// Floating "download with GDM" button over every video on the page.
const ext = globalThis.browser || globalThis.chrome
const TXT = {
  en: { tip: 'Download with GDM', sent: 'Sent to GDM' },
  ar: { tip: 'تحميل بواسطة GDM', sent: 'تم الإرسال إلى GDM' },
  fr: { tip: 'Télécharger avec GDM', sent: 'Envoyé à GDM' },
}
let lang = 'en'
let enabled = true
try {
  ext.storage.local.get(['lang', 'enabled']).then?.((s) => { lang = TXT[s.lang] ? s.lang : 'en'; enabled = s.enabled !== false })
} catch { /* defaults */ }
try {
  ext.storage.onChanged.addListener((c) => {
    if (c.enabled) { enabled = c.enabled.newValue !== false; if (!enabled) hide() }
    if (c.lang) lang = TXT[c.lang.newValue] ? c.lang.newValue : 'en'
  })
} catch { /* no live updates */ }
const tx = () => TXT[lang] || TXT.en

const MIN_W = 200, MIN_H = 120
const host = document.createElement('div')
host.style.cssText = 'position:fixed;inset:0 auto auto 0;z-index:2147483647;pointer-events:none'
const root = host.attachShadow({ mode: 'closed' })
root.innerHTML = `<style>
button{position:fixed;display:none;pointer-events:auto;align-items:center;gap:6px;height:32px;padding:0 12px;border:0;border-radius:16px;
background:#4f46e5;color:#fff;font:600 13px system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 8px #0006}
button:hover,button:focus-visible{background:#4338ca;outline:2px solid #fff}
b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fff;color:#4f46e5;font-size:13px}
</style><button type="button"><b>G</b><span></span></button>`
const btn = root.querySelector('button')
const label = btn.querySelector('span')
let current = null, hideTimer = 0

function place() {
  if (!current || !current.isConnected) return hide()
  const r = current.getBoundingClientRect()
  if (r.width < MIN_W || r.height < MIN_H || r.bottom < 0 || r.top > innerHeight) return hide()
  const rtl = getComputedStyle(document.documentElement).direction === 'rtl'
  btn.style.display = 'flex'
  btn.style.top = `${Math.max(r.top, 0) + 10}px`
  btn.style.left = `${rtl ? r.right - 10 - btn.offsetWidth : Math.max(r.left, 0) + 10}px`
  label.textContent = tx().tip
  btn.title = tx().tip
}
function hide() { btn.style.display = 'none'; current = null }
function show(v) { clearTimeout(hideTimer); current = v; place() }

document.addEventListener('mouseover', (e) => {
  const v = e.target instanceof HTMLVideoElement ? e.target : null
  if (v && enabled) show(v)
}, true)
document.addEventListener('mouseout', (e) => {
  if (e.target instanceof HTMLVideoElement) hideTimer = setTimeout(hide, 1500)
}, true)
btn.addEventListener('mouseenter', () => clearTimeout(hideTimer))
btn.addEventListener('mouseleave', () => { hideTimer = setTimeout(hide, 800) })
addEventListener('scroll', place, true)
addEventListener('resize', place)

btn.addEventListener('click', async (e) => {
  e.preventDefault(); e.stopPropagation()
  const v = current
  const src = v?.currentSrc || v?.src || ''
  // blob:/MSE sources cannot be fetched from outside the page: give the page address to the video reader
  const url = /^https?:/i.test(src) ? src : location.href
  label.textContent = '…'
  try {
    const r = await ext.runtime.sendMessage({ type: 'video', url, referer: location.href })
    label.textContent = r?.error ? r.error : tx().sent
  } catch (err) { label.textContent = String(err.message || err) }
  setTimeout(() => { label.textContent = tx().tip }, 2500)
})

;(document.body || document.documentElement).appendChild(host)
