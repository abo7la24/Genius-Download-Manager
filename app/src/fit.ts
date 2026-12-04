import { useEffect, useRef } from 'react'

// Keeps the window exactly as tall as the form inside it.
export function useFit() {
  const sent = useRef(0)
  // after every render: the "Loading" line and the form that replaces it are different elements
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.win')
    if (!el) return
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight
      if (h && h !== sent.current) window.gdm.fit?.((sent.current = h))
    })
    ro.observe(el)
    return () => ro.disconnect()
  })
}
