import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download as DownloadIcon, Pause, Play, Plus, Puzzle, Settings as Gear, Trash2, ArrowUp, ArrowDown, ChevronDown, ChevronRight, CircleStop, ListChecks, CalendarClock, ListStart, ListX, Check, File, FileArchive, FileText, Music, Package, Film, Folder } from 'lucide-react'
import { api, msg, type BrowserInfo, type Category, type Download, type Status, type UpdateState } from './api'
import { bytes, eta, percent, speed, statusLabel } from './format'
import { AddDialog, BatchDialog, ConfirmClear, ConfirmRemove, DetailDialog, SchedulerDialog, SettingsDialog, type Tab } from './dialogs'
import { MenuBar, type MenuDef } from './menubar'
import { BrowserSetup } from './browsersetup'
import { locale, setLang, t, translateError, useLang } from './i18n'

type Filter = 'all' | 'queue' | Category | 'unfinished' | 'active' | 'queued' | 'paused' | 'stopped' | 'done'
type SortKey = 'queue' | 'file_name' | 'size_bytes' | 'status' | 'left' | 'speed' | 'updated_at' | 'created_at'
interface Node { id: Filter; label: string; test: (d: Download) => boolean; children?: Node[] }

const ICONS: Record<Category, typeof File> = { compressed: FileArchive, documents: FileText, music: Music, programs: Package, video: Film, other: File }
const secondsLeft = (d: Download) => (d.status === 'downloading' && d.speed && d.size_bytes ? (d.size_bytes - d.downloaded_bytes) / d.speed : Infinity)
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: '2-digit' })
const inQueue = (d: Download) => !!d.queue && d.status !== 'completed' && d.status !== 'cancelled'
const showCategoriesSaved = () => { try { return localStorage.getItem('gdm.categories') !== 'off' } catch { return true } }

interface Toast { id: number; text: string; error?: boolean }

export function App() {
  useLang() // re-draw everything when the language changes
  const [list, setList] = useState<Download[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [sel, setSel] = useState<string[]>([])
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'created_at', dir: -1 })
  const [dialog, setDialog] = useState<'add' | 'batch' | 'browser' | 'clear' | 'scheduler' | { settings: Tab } | { detail: string } | { remove: string } | null>(null)
  const [showTree, setShowTree] = useState(showCategoriesSaved)
  const [closed, setClosed] = useState<Filter[]>(['unfinished'])
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [dir, setDir] = useState('')
  const [bInfo, setBInfo] = useState<BrowserInfo | null>(null)
  const [upd, setUpd] = useState<UpdateState | null>(null)
  const prev = useRef<Map<string, Status>>(new Map())

  const status = (...s: Status[]) => (d: Download) => s.includes(d.status)
  const category = (id: Category, label: string): Node => ({ id, label, test: (d) => d.category === id })
  const TREE: Node[] = [
    { id: 'all', label: t('All'), test: () => true, children: [
      category('compressed', t('Compressed')), category('documents', t('Documents')), category('music', t('Music')),
      category('programs', t('Programs')), category('video', t('Video')),
    ] },
    { id: 'unfinished', label: t('Unfinished'), test: (d) => d.status !== 'completed', children: [
      { id: 'active', label: t('Downloading'), test: status('downloading') },
      { id: 'queued', label: t('Waiting'), test: status('queued') },
      { id: 'paused', label: t('Paused'), test: status('paused') },
      { id: 'stopped', label: t('Failed or cancelled'), test: status('failed', 'cancelled') },
    ] },
    { id: 'done', label: t('Done'), test: status('completed') },
    { id: 'queue', label: t('Queue'), test: (d) => inQueue(d) },
  ]
  const NODES = TREE.flatMap((n) => [n, ...(n.children ?? [])])
  const COLS: { key: SortKey; label: string; w: string }[] = [
    { key: 'file_name', label: t('Name'), w: '22%' },
    { key: 'queue', label: t('Queue'), w: '7%' },
    { key: 'size_bytes', label: t('Size'), w: '10%' },
    { key: 'status', label: t('Status'), w: '17%' },
    { key: 'left', label: t('Time left'), w: '11%' },
    { key: 'speed', label: t('Speed'), w: '11%' },
    { key: 'updated_at', label: t('Last try'), w: '11%' },
    { key: 'created_at', label: t('Added'), w: '11%' },
  ]

  const toast = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random()
    setToasts((x) => [...x, { id, text, error }])
    if (!error) setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 5000)
  }, [])

  const apply = useCallback((next: Download[]) => {
    for (const d of next) {
      const was = prev.current.get(d.id)
      if (was && was !== d.status) {
        if (d.status === 'failed') toast(t('{name} failed: {error}', { name: d.file_name, error: translateError(d.error) }), true)
        if (d.status === 'completed') toast(t('{name} is done', { name: d.file_name }))
      }
    }
    prev.current = new Map(next.map((d) => [d.id, d.status]))
    setList(next)
  }, [toast])

  useEffect(() => {
    api.list().then(apply)
    api.getSettings().then((s) => { setDir(s.download_dir); setLang(s.lang) })
    const off1 = api.onUpdate(apply)
    const off2 = api.onLang(setLang) // the language can also change from elsewhere, for example the tray
    api.updateState().then(setUpd)
    const off3 = api.onUpdateState(setUpd)
    return () => { off1(); off2(); off3() }
  }, [apply])

  // until the browser add-on has connected once, keep a gentle reminder on screen
  useEffect(() => {
    let on = true
    const tick = () => api.browserInfo().then((i) => on && setBInfo(i)).catch(() => {})
    tick()
    const timer = setInterval(() => { if (!bInfo?.everSeen) tick() }, 10000)
    return () => { on = false; clearInterval(timer) }
  }, [bInfo?.everSeen])

  const act = (p: Promise<unknown>) => p.catch((e) => toast(msg(e), true))
  const all = list ?? []
  const shown = useMemo(() => {
    const f = NODES.find((x) => x.id === filter)!
    const val = (d: Download) => (sort.key === 'left' ? secondsLeft(d) : sort.key === 'queue' ? Number(inQueue(d)) : d[sort.key] ?? 0)
    return all.filter(f.test).sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir)
  }, [all, filter, sort]) // eslint-disable-line react-hooks/exhaustive-deps

  const selected = all.filter((d) => sel.includes(d.id))
  const pausable = (d: Download) => d.status === 'downloading' || d.status === 'queued'
  const canPause = selected.some(pausable)
  const canResume = selected.some((d) => d.status === 'paused' || d.status === 'failed')
  const totalSpeed = all.reduce((n, d) => n + (d.status === 'downloading' ? d.speed : 0), 0)
  const active = all.filter((d) => d.status === 'downloading').length
  const finished = all.filter((d) => d.status === 'completed').map((d) => d.id)

  const resumeSelected = () => selected.forEach((d) => act(api.resume(d.id)))
  const pauseSelected = () => selected.forEach((d) => act(api.pause(d.id)))
  const stopAll = () => all.filter(pausable).forEach((d) => act(api.pause(d.id)))
  const resumeAll = () => all.filter((d) => d.status === 'paused').forEach((d) => act(api.resume(d.id)))
  const removeSelected = () => selected.length === 1 ? setDialog({ remove: selected[0].id }) : selected.forEach((d) => act(api.remove(d.id, false)))
  const waiting = all.some((d) => inQueue(d) && d.status !== 'downloading' && d.status !== 'queued')
  const queueBusy = all.some((d) => inQueue(d) && pausable(d))
  const canQueue = selected.some((d) => !inQueue(d) && d.status !== 'completed' && d.status !== 'cancelled')
  const canUnqueue = selected.some(inQueue)
  const queueSelected = () => selected.forEach((d) => act(api.queueAdd(d.id)))
  const unqueueSelected = () => selected.forEach((d) => act(api.queueRemove(d.id)))
  const toggleTree = () => setShowTree((on) => {
    try { localStorage.setItem('gdm.categories', on ? 'off' : 'on') } catch { /* only a convenience */ }
    return !on
  })

  const one = selected.length === 1 ? selected[0] : null
  const anyPausable = all.some(pausable)
  const anyPaused = all.some((d) => d.status === 'paused')
  const MENUS: MenuDef[] = [
    { label: t('Tasks'), items: [
      { label: t('Add link'), run: () => setDialog('add') },
      { label: t('Add many links'), run: () => setDialog('batch') },
      null,
      { label: t('Start queue'), run: () => act(api.queueStart()), disabled: !waiting },
      { label: t('Stop queue'), run: () => act(api.queueStop()), disabled: !queueBusy },
      { label: t('Scheduler'), run: () => setDialog('scheduler') },
      null,
      { label: t('Settings'), run: () => setDialog({ settings: 'General' }) },
    ] },
    { label: t('Downloads'), items: [
      { label: t('Resume'), run: resumeSelected, disabled: !canResume },
      { label: t('Pause'), run: pauseSelected, disabled: !canPause },
      { label: t('Resume all'), run: resumeAll, disabled: !anyPaused },
      { label: t('Stop all'), run: stopAll, disabled: !anyPausable },
      null,
      { label: t('Add to queue'), run: queueSelected, disabled: !canQueue },
      { label: t('Remove from queue'), run: unqueueSelected, disabled: !canUnqueue },
      null,
      { label: t('Details'), run: () => setDialog({ detail: one!.id }), disabled: !one },
      { label: t('Open file'), run: () => act(api.openFile(one!.id)), disabled: one?.status !== 'completed' },
      { label: t('Show in folder'), run: () => act(api.openFolder(one!.id)), disabled: !one },
      { label: t('Copy link'), run: () => navigator.clipboard.writeText(one!.url), disabled: !one },
      null,
      { label: t('Remove…'), run: removeSelected, disabled: !selected.length },
      { label: t('Remove completed'), run: () => setDialog('clear'), disabled: !finished.length },
    ] },
    { label: t('View'), items: [{ label: t('Show categories'), run: toggleTree, checked: showTree }] },
    { label: t('Help'), items: [
      { label: t('Add GDM to your browser…'), run: () => setDialog('browser') },
      { label: t('Updates'), run: () => setDialog({ settings: 'Updates' }) },
    ] },
  ]

  const node = (n: Node, depth: number) => (
    <div key={n.id}>
      <div className="node" style={{ paddingInlineStart: depth * 18 }}>
        {n.children ? (
          <button className="twist" aria-expanded={!closed.includes(n.id)} aria-label={t('Show or hide {name}', { name: n.label })}
            onClick={() => setClosed((c) => (c.includes(n.id) ? c.filter((x) => x !== n.id) : [...c, n.id]))}>
            {closed.includes(n.id) ? <ChevronRight size={12} className="flip" /> : <ChevronDown size={12} />}
          </button>
        ) : <span className="twist" />}
        <button className="leaf" aria-current={filter === n.id} onClick={() => { setFilter(n.id); setSel([]) }}>
          <Folder size={14} aria-hidden />
          <span className="label">{n.label}</span><span className="count">{all.filter(n.test).length}</span>
        </button>
      </div>
      {!closed.includes(n.id) && n.children?.map((c) => node(c, depth + 1))}
    </div>
  )

  function click(e: React.MouseEvent, id: string) {
    if (e.ctrlKey || e.metaKey) setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    else if (e.shiftKey && sel.length) {
      const ids = shown.map((d) => d.id)
      const a = ids.indexOf(sel[sel.length - 1])
      const b = ids.indexOf(id)
      setSel(ids.slice(Math.min(a, b), Math.max(a, b) + 1))
    } else setSel([id])
  }

  function key(e: React.KeyboardEvent, d: Download, i: number) {
    const rows = e.currentTarget.parentElement!.children
    if (e.key === 'ArrowDown') { e.preventDefault(); (rows[i + 1] as HTMLElement | undefined)?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (rows[i - 1] as HTMLElement | undefined)?.focus() }
    else if (e.key === 'Enter') setDialog({ detail: d.id })
    else if (e.key === ' ') { e.preventDefault(); setSel((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id])) }
    else if (e.key === 'Delete') setDialog({ remove: d.id })
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      const r = e.currentTarget.getBoundingClientRect()
      setMenu({ x: r.left + 40, y: r.bottom, id: d.id })
    }
  }

  const find = (id: string) => all.find((d) => d.id === id)
  const detail = typeof dialog === 'object' && dialog && 'detail' in dialog ? find(dialog.detail) : undefined
  const removing = typeof dialog === 'object' && dialog && 'remove' in dialog ? find(dialog.remove) : undefined
  const close = () => setDialog(null)

  return (
    <div className={showTree ? 'app' : 'app notree'} onClick={() => setMenu(null)}>
      <header className="toolbar">
        <h1 className="sr">{t('Genius Download Manager downloads')}</h1>
        <MenuBar menus={MENUS} />
        <div className="tools" role="toolbar" aria-label={t('Actions')}>
          <button className="tool add" onClick={() => setDialog('add')}><Plus size={26} aria-hidden /> {t('Add link')}</button>
          <span className="sep" />
          <button className="tool" disabled={!canResume} onClick={resumeSelected}><Play size={26} aria-hidden /> {t('Resume')}</button>
          <button className="tool" disabled={!canPause} onClick={pauseSelected}><Pause size={26} aria-hidden /> {t('Pause')}</button>
          <button className="tool" disabled={!anyPausable} onClick={stopAll}><CircleStop size={26} aria-hidden /> {t('Stop all')}</button>
          <span className="sep" />
          <button className="tool" disabled={!selected.length} onClick={removeSelected}><Trash2 size={26} aria-hidden /> {t('Remove')}</button>
          <button className="tool" disabled={!finished.length} onClick={() => setDialog('clear')}><ListChecks size={26} aria-hidden /> {t('Remove completed')}</button>
          <span className="sep" />
          <button className="tool" onClick={() => setDialog('scheduler')}><CalendarClock size={26} aria-hidden /> {t('Scheduler')}</button>
          <button className="tool" disabled={!waiting} onClick={() => act(api.queueStart())}><ListStart size={26} aria-hidden /> {t('Start queue')}</button>
          <button className="tool" disabled={!queueBusy} onClick={() => act(api.queueStop())}><ListX size={26} aria-hidden /> {t('Stop queue')}</button>
          <span className="grow" />
          <button className="tool" onClick={() => setDialog('browser')}><Puzzle size={26} aria-hidden /> {t('Add to browser')}</button>
          <button className="tool" onClick={() => setDialog({ settings: 'General' })}><Gear size={26} aria-hidden /> {t('Settings')}</button>
        </div>
      </header>

      {showTree && <nav className="sidebar" aria-label={t('Filter downloads')}>{TREE.map((n) => node(n, 0))}</nav>}

      <main className="main">
        {upd?.status === 'ready' && (
          <div className="notice" role="status">
            <span>{t('GDM {version} is ready. It installs when you close the program, or right now.', { version: upd.version ?? '' })}</span>
            <button className="btn sm primary" onClick={() => api.updateInstall()}>{t('Restart now')}</button>
          </div>
        )}
        {bInfo && !bInfo.everSeen && (
          <div className="notice" role="status">
            <span>{t('Your browser is not connected yet, so downloads there will not come to GDM.')}</span>
            <button className="btn sm primary" onClick={() => setDialog('browser')}>{t('Add to browser')}</button>
          </div>
        )}
        {list === null ? (
          <table className="skeleton" aria-label={t('Loading downloads')}><tbody>
            {[0, 1, 2, 3].map((i) => <tr key={i}><td colSpan={8}><i style={{ width: `${70 - i * 10}%` }} /></td></tr>)}
          </tbody></table>
        ) : shown.length === 0 ? (
          <div className="empty"><div>
            <DownloadIcon size={32} aria-hidden />
            <h2>{all.length === 0 ? t('Nothing here yet') : t('Nothing in this list')}</h2>
            <p>{all.length === 0 ? t('Paste a link and it will show up here.') : t('Pick another filter on the left to see your other downloads.')}</p>
            {all.length === 0 && <button className="btn primary" onClick={() => setDialog('add')}><Plus size={16} /> {t('Add link')}</button>}
          </div></div>
        ) : (
          <table role="grid" aria-label={t('Downloads')}>
            <thead><tr>
              {COLS.map((c) => (
                <th key={c.key} className={c.key === 'updated_at' || c.key === 'created_at' ? 'date' : undefined} style={{ width: c.w }} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : 1 }))}>
                    {c.label}{sort.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </button>
                </th>
              ))}
            </tr></thead>
            <tbody>
              {shown.map((d, i) => (
                <tr key={d.id} tabIndex={0} aria-selected={sel.includes(d.id)}
                  onClick={(e) => { e.stopPropagation(); click(e, d.id) }}
                  onDoubleClick={() => setDialog({ detail: d.id })}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!sel.includes(d.id)) setSel([d.id]); setMenu({ x: e.clientX, y: e.clientY, id: d.id }) }}
                  onKeyDown={(e) => key(e, d, i)}>
                  <td><div className="name" title={d.file_name}>{((Icon) => <Icon size={16} aria-hidden />)(ICONS[d.category] ?? File)}<span dir="auto">{d.file_name}</span></div></td>
                  <td>{inQueue(d) && <span role="img" aria-label={t('In the queue')}><Check size={14} aria-hidden /></span>}</td>
                  <td className="num">{bytes(d.size_bytes)}</td>
                  <td className={d.status === 'failed' ? 'err' : d.status === 'completed' ? 'ok' : d.status === 'paused' ? 'warn' : ''} title={d.error ? translateError(d.error) : undefined}>
                    {statusLabel(d.status)}{d.size_bytes && d.status !== 'completed' && d.status !== 'cancelled' ? <> · <bdi>{percent(d)}%</bdi></> : null}
                  </td>
                  <td className="muted">{eta(d)}</td>
                  <td className="muted num">{d.status === 'downloading' ? speed(d.speed) : ''}</td>
                  <td className="muted date">{shortDate(d.updated_at)}</td>
                  <td className="muted date">{shortDate(d.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>

      <footer className="statusbar">
        <span>{t('{n} active', { n: active })}</span>
        <span><bdi>{speed(totalSpeed) || t('Idle')}</bdi></span>
        <span>{t('{n} total', { n: all.length })}</span>
      </footer>

      {menu && (() => {
        const d = find(menu.id)
        if (!d) return null
        const item = (label: string, fn: () => unknown, show = true) => show && <button role="menuitem" onClick={() => { setMenu(null); fn() }}>{label}</button>
        return (
          <div className="menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}>
            {item(t('Details'), () => setDialog({ detail: d.id }))}
            {item(t('Open file'), () => act(api.openFile(d.id)), d.status === 'completed')}
            {item(t('Show in folder'), () => act(api.openFolder(d.id)))}
            <div className="sep" />
            {item(t('Pause'), () => act(api.pause(d.id)), d.status === 'downloading' || d.status === 'queued')}
            {item(t('Resume'), () => act(api.resume(d.id)), d.status === 'paused' || d.status === 'failed')}
            {item(t('Start over'), () => act(api.retry(d.id)), d.status === 'failed' || d.status === 'cancelled' || d.status === 'paused')}
            {item(t('Add to queue'), () => act(api.queueAdd(d.id)), !inQueue(d) && d.status !== 'completed' && d.status !== 'cancelled')}
            {item(t('Remove from queue'), () => act(api.queueRemove(d.id)), inQueue(d))}
            {item(t('Copy link'), () => navigator.clipboard.writeText(d.url))}
            <div className="sep" />
            {item(t('Remove…'), () => setDialog({ remove: d.id }))}
          </div>
        )
      })()}

      {dialog === 'browser' && <BrowserSetup onClose={() => { close(); api.browserInfo().then(setBInfo) }} />}
      {dialog === 'add' && <AddDialog defaultDir={dir} onClose={close} onAdded={() => api.list().then(apply)} />}
      {dialog === 'batch' && <BatchDialog defaultDir={dir} onClose={close} onAdded={() => api.list().then(apply)} />}
      {dialog === 'scheduler' && <SchedulerDialog onClose={close} onError={(m) => toast(m, true)} />}
      {dialog === 'clear' && <ConfirmClear ids={finished} onClose={() => { close(); setSel([]) }} />}
      {typeof dialog === 'object' && dialog && 'settings' in dialog && <SettingsDialog initialTab={dialog.settings} onClose={() => { close(); api.getSettings().then((s) => setDir(s.download_dir)) }} onError={(m) => toast(m, true)} onSetup={() => setDialog('browser')} />}
      {detail && <DetailDialog d={detail} onClose={close} />}
      {removing && <ConfirmRemove d={removing} onClose={() => { close(); setSel([]) }} />}

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className="toast" role={x.error ? 'alert' : 'status'}>
            <span>{x.text}</span>
            <button aria-label={t('Dismiss')} onClick={() => setToasts((y) => y.filter((z) => z.id !== x.id))}>✕</button>
          </div>
        ))}
      </div>
    </div>
  )
}
