// Liste des pièces de la vue 3D : masquer, isoler, tout réafficher. L'état ne sort jamais de l'affichage.
import type { Project } from './types'
import { ic } from './icons'
import { roomMetrics } from './metres'

export interface RoomListHooks {
  project: () => Project | null
  hidden: () => ReadonlySet<string>
  /** frame : recadrer la vue sur ce qui reste visible */
  set: (hidden: Set<string>, frame: boolean) => void
  close: () => void
}

export class RoomList {
  constructor(private panel: HTMLElement, private chip: HTMLElement, private on: RoomListHooks) {}

  private off(p: Project) { const h = this.on.hidden(); return p.rooms.filter((r) => h.has(r.id)) }

  toggle(id: string) {
    const h = new Set(this.on.hidden())
    if (!h.delete(id)) h.add(id)
    this.on.set(h, false)
  }
  /** N'affiche que cette pièce ; si elle est déjà seule, réaffiche tout. */
  isolate(id: string) {
    const p = this.on.project()
    if (p) this.on.set(this.alone(p) === id ? new Set() : new Set(p.rooms.filter((r) => r.id !== id).map((r) => r.id)), true)
  }
  all() { this.on.set(new Set(), true) }

  private alone(p: Project) {
    const h = this.on.hidden(), shown = p.rooms.filter((r) => !h.has(r.id))
    return p.rooms.length > 1 && shown.length === 1 ? shown[0].id : null
  }

  render() {
    const p = this.on.project(), off = p ? this.off(p) : [], alone = p && this.alone(p)
    this.chip.hidden = !off.length
    if (p && off.length) {
      this.chip.innerHTML = `${ic('eyeOff', 16)}<span class="t"></span><button>${ic('eye', 15)}Tout afficher</button>`
      this.chip.querySelector('.t')!.textContent = alone ? `Uniquement : ${p.rooms.find((r) => r.id === alone)!.name}` : off.length === p.rooms.length ? 'Toutes les pièces sont masquées' : off.length === 1 ? `1 pièce masquée : ${off[0].name}` : `${off.length} pièces masquées`
      this.chip.querySelector('button')!.onclick = () => this.all()
    }
    if (!this.panel.classList.contains('show')) return
    const h = this.on.hidden(), top = this.panel.querySelector('.rl-list')?.scrollTop ?? 0
    this.panel.innerHTML = `<div class="cut-head"><b>${ic('rooms', 16)}Pièces affichées</b><button class="cut-x" title="Fermer" aria-label="Fermer">${ic('x', 16)}</button></div>
      <div class="rl-list">${(p?.rooms ?? []).map((r) => {
        const o = h.has(r.id), a = roomMetrics(r).floorArea
        return `<div class="rl-row${o ? ' off' : ''}" data-id="${r.id}"><button class="rl-eye" aria-pressed="${!o}" title="${o ? 'Afficher' : 'Masquer'} cette pièce">${ic(o ? 'eyeOff' : 'eye', 17)}<span class="n"></span><small>${a != null ? `${a.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²` : ''}</small></button><button class="rl-solo${alone === r.id ? ' active' : ''}" aria-pressed="${alone === r.id}" title="${alone === r.id ? 'Réafficher tout le logement' : 'N’afficher que cette pièce'}">${ic('focus', 15)}Isoler</button></div>`
      }).join('')}</div>
      <button class="btn rl-all"${off.length ? '' : ' disabled'}>${ic('eye', 16)}Tout afficher</button>`
    const list = this.panel.querySelector('.rl-list')!
    list.scrollTop = top
    list.querySelectorAll<HTMLElement>('.rl-row').forEach((row) => {
      const id = row.dataset.id!
      row.querySelector('.n')!.textContent = p!.rooms.find((r) => r.id === id)!.name
      row.querySelector<HTMLButtonElement>('.rl-eye')!.onclick = () => this.toggle(id)
      row.querySelector<HTMLButtonElement>('.rl-solo')!.onclick = () => this.isolate(id)
    })
    this.panel.querySelector<HTMLButtonElement>('.cut-x')!.onclick = () => this.on.close()
    this.panel.querySelector<HTMLButtonElement>('.rl-all')!.onclick = () => this.all()
  }
}
