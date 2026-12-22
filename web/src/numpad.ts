import { ic } from './icons'

/** Pavé numérique sur écran tactile : le clavier du téléphone cacherait la 3D. f.text reçoit les chiffres tapés. */
export function numPad(pad: HTMLElement, o: { title: string; now: string; unit: string; f: { text: string }; ok: () => void; close: () => void }) {
  const { f } = o
  pad.hidden = false
  pad.innerHTML = `<div class="pad-top"><span>${o.title}</span><output></output><button data-n="x" title="Fermer" aria-label="Fermer">${ic('x', 18)}</button></div><div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '<'].map((n) => `<button data-n="${n}"${n === '<' ? ' aria-label="Effacer"' : ''}>${n === '<' ? '⌫' : n}</button>`).join('')}</div><button class="primary" data-n="ok">Valider</button>`
  const out = pad.querySelector('output')!
  const show = () => { out.textContent = f.text ? `${f.text} ${o.unit}` : o.now; out.classList.toggle('old', !f.text) }
  show()
  pad.onclick = (e) => {
    const n = (e.target as Element).closest<HTMLElement>('[data-n]')?.dataset.n
    if (!n) return
    if (n === 'x') { o.close(); return }
    if (n === 'ok') { o.ok(); return }
    if (n === '<') f.text = f.text.slice(0, -1)
    else if (f.text.length < 6 && !(n === ',' && (!f.text || f.text.includes(',')))) f.text += n
    show()
  }
}
