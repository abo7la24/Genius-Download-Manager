import { useEffect, useRef, useState } from 'react'

export interface MenuItem { label: string; run: () => unknown; disabled?: boolean; checked?: boolean }
export interface MenuDef { label: string; items: (MenuItem | null)[] } // null is a separator

// The row of menus under the window title. Arrows move inside it, Esc closes and goes back.
export function MenuBar({ menus }: { menus: MenuDef[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const top = (i: number) => ref.current!.querySelectorAll<HTMLButtonElement>('[aria-haspopup]')[i]

  useEffect(() => {
    if (open === null) return
    ref.current!.querySelector<HTMLButtonElement>('.menu button:not(:disabled)')?.focus()
    const away = (e: PointerEvent) => { if (!ref.current!.contains(e.target as Node)) setOpen(null) }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [open])

  function key(e: React.KeyboardEvent, i: number) {
    const side = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * (document.documentElement.dir === 'rtl' ? -1 : 1)
    if (side) {
      e.preventDefault()
      const next = (i + side + menus.length) % menus.length
      top(next).focus()
      if (open !== null) setOpen(next)
    } else if (e.key === 'Escape') {
      setOpen(null)
      top(i).focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (open !== i) return setOpen(i)
      const items = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('.menu button:not(:disabled)'))
      const at = items.indexOf(document.activeElement as HTMLButtonElement)
      items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
    } else if (e.key === 'Tab') setOpen(null)
  }

  return (
    <div className="menubar" role="menubar" ref={ref}>
      {menus.map((m, i) => (
        <div key={i} className="menuhead" onKeyDown={(e) => key(e, i)}>
          <button role="menuitem" aria-haspopup="menu" aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)} onPointerEnter={() => open !== null && setOpen(i)}>{m.label}</button>
          {open === i && (
            <div className="menu" role="menu" aria-label={m.label}>
              {m.items.map((x, j) => x ? (
                <button key={j} role={x.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={x.checked} disabled={x.disabled}
                  onClick={() => { setOpen(null); top(i).focus(); x.run() }}>{x.checked ? '✓ ' : ''}{x.label}</button>
              ) : <div key={j} className="sep" role="separator" />)}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
