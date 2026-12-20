// Zoom à deux doigts, molette et glisser pour un dessin SVG en lecture (coupes, élévations).
export function attachPanZoom(svg: SVGSVGElement) {
  const vb0 = svg.viewBox.baseVal
  const vb = { x: vb0.x, y: vb0.y, w: vb0.width, h: vb0.height }
  const full = { ...vb }
  const pts = new Map<number, { x: number; y: number }>()
  let start: { d: number; mx: number; my: number; vb: typeof vb } | null = null
  const apply = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`)
  // échelle et décalage écran -> dessin (preserveAspectRatio meet, centré)
  const map = () => {
    const r = svg.getBoundingClientRect()
    const s = Math.max(vb.w / r.width, vb.h / r.height)
    return { r, s, ox: (r.width - vb.w / s) / 2, oy: (r.height - vb.h / s) / 2 }
  }
  const state = () => {
    const v = [...pts.values()]
    const mx = v.reduce((a, p) => a + p.x, 0) / v.length, my = v.reduce((a, p) => a + p.y, 0) / v.length
    const d = v.length > 1 ? Math.max(10, Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y)) : 1
    return { d, mx, my }
  }
  const restart = () => { start = pts.size ? { ...state(), vb: { ...vb } } : null }
  svg.style.touchAction = 'none'
  svg.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); svg.setPointerCapture(e.pointerId); restart() })
  svg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !start) return
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const st = state()
    const k = pts.size > 1 ? start.d / st.d : 1
    const m = map()
    const s0 = m.s // échelle avant changement
    const wx = start.vb.x + (start.mx - m.r.left - m.ox) * s0
    const wy = start.vb.y + (start.my - m.r.top - m.oy) * s0
    vb.w = Math.min(full.w * 3, Math.max(full.w / 25, start.vb.w * k))
    vb.h = vb.w * (start.vb.h / start.vb.w)
    const m2 = map()
    vb.x = wx - (st.mx - m2.r.left - m2.ox) * m2.s
    vb.y = wy - (st.my - m2.r.top - m2.oy) * m2.s
    apply()
  })
  const end = (e: PointerEvent) => { pts.delete(e.pointerId); restart() }
  svg.addEventListener('pointerup', end)
  svg.addEventListener('pointercancel', end)
  svg.addEventListener('wheel', (e) => {
    e.preventDefault()
    const m = map()
    const wx = vb.x + (e.clientX - m.r.left - m.ox) * m.s, wy = vb.y + (e.clientY - m.r.top - m.oy) * m.s
    const k = Math.exp(e.deltaY * 0.0015)
    const nw = Math.min(full.w * 3, Math.max(full.w / 25, vb.w * k)), kk = nw / vb.w
    vb.x = wx - (wx - vb.x) * kk; vb.y = wy - (wy - vb.y) * kk; vb.w = nw; vb.h *= kk
    apply()
  }, { passive: false })
  svg.addEventListener('dblclick', () => { Object.assign(vb, full); apply() })
}
