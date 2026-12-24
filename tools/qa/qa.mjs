// Contrôle visuel de la WebApp : parcourt la démo sur 4 tailles d'écran, enregistre les captures
// et échoue en cas d'erreur JavaScript, de bouton introuvable, de réseau isolé, de tuyaux qui se
// croisent ou de porte bloquée.
// Usage : node qa.mjs <adresse> <dossier des captures> [desk,tab,tabp,phone]
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'

const base = (process.argv[2] ?? 'http://localhost:4173').replace(/\/$/, '')
const out = process.argv[3] ?? 'qa-shots'
const sizes = process.argv[4] ? process.argv[4].split(',') : ['desk', 'tab', 'tabp', 'phone']
mkdirSync(out, { recursive: true })
const chrome = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const b = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const VP = {
  desk: { width: 1440, height: 900 },
  tab: { width: 1180, height: 820, isMobile: true, hasTouch: true },
  tabp: { width: 820, height: 1180, isMobile: true, hasTouch: true },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
}
const problems = []
for (const s of sizes) {
  const pg = await b.newPage()
  pg.on('pageerror', (e) => problems.push(`${s} : erreur JavaScript : ${e.message}`))
  await pg.setViewport(VP[s])
  await pg.goto(base + '/?e2e', { waitUntil: 'networkidle0', timeout: 60000 })
  await pg.evaluate(() => localStorage.clear())
  await pg.reload({ waitUntil: 'networkidle0' })
  const shot = async (n) => { await wait(600); await pg.screenshot({ path: `${out}/${s}-${n}.png` }) }
  const click = async (sel) => {
    const el = await pg.$(sel)
    if (!el) { problems.push(`${s} : élément introuvable ${sel}`); return false }
    await el.evaluate((e) => e.click())
    return true
  }
  await shot('00-accueil')
  await click('#demoBtn'); await wait(800)
  if (s === 'desk') {
    const r = await pg.evaluate(() => ({
      clashes: window.__clashes(true).length,
      blockers: window.__doorBlockers().length,
      unconnected: window.__unconnected(),
    }))
    if (r.clashes) problems.push(`démo : ${r.clashes} croisement(s) de réseaux`)
    if (r.blockers) problems.push(`démo : ${r.blockers} meuble(s) devant une porte`)
    if (r.unconnected.length) problems.push(`démo : réseaux sans source : ${r.unconnected.join(', ')}`)
  }
  await shot('01-plan')
  await click('.layer-switch button[data-layer="elec"]'); await shot('02-plan-elec')
  await click('.layer-switch button[data-layer="plumb"]'); await shot('03-plan-eau')
  if (s === 'desk') {
    // tracé corrigé sur le plan : un tronçon tiré à la souris, puis annulé
    const tr = () => pg.evaluate(() => { const e = window.__editor(), n = e.project().networks.find((x) => x.type === 'cold' && x.points.length > 3); e.select(n.id); return JSON.stringify(n.points) })
    const t0 = await tr(), q = await (await pg.$('[data-nh^="m"]')).boundingBox(), x = q.x + q.width / 2, y = q.y + q.height / 2
    await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 20, y + 40, { steps: 5 }); await shot('03b-plan-trace-tire'); await pg.mouse.up(); await wait(200)
    if (await tr() === t0) problems.push('tirer un tronçon sur le plan ne modifie pas le tracé')
    await click('#undoBtn'); await wait(200)
    if (await tr() !== t0) problems.push('annuler ne remet pas le tracé du plan en place')
    await pg.evaluate(() => window.__editor().select(null))
  }
  await click('.layer-switch button[data-layer="archi"]')
  await click('#furnBtn'); await click('#elecBtn'); await shot('04-plan-sans-mob-elec'); await click('#furnBtn'); await click('#elecBtn')
  // ouverture et ligne de coupe tirées sur le plan, champ vidé, puis annulées
  {
    const lire = () => pg.evaluate(() => { const p = window.__editor().project(); return JSON.stringify([p.rooms, p.sections]) })
    const choisir = (id) => pg.evaluate((i) => { const e = window.__editor(); e.select(null); e.fit(); e.select(i) }, id)
    const tirer = async (sel, dx, dy, nom) => {
      const r = await pg.evaluate((q) => { const b = document.querySelector(`#planHost ${q} path`)?.getBoundingClientRect(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 } }, sel)
      if (!r) { problems.push(`${s} : poignée introuvable ${sel}`); return }
      await pg.mouse.move(r.x, r.y); await pg.mouse.down(); await pg.mouse.move(r.x + dx, r.y + dy, { steps: 5 }); await shot(nom); await pg.mouse.up(); await wait(200)
    }
    const annuler = async () => { await click('#undoBtn'); await wait(200) }
    const ids = await pg.evaluate(() => { const p = window.__editor().project(); p.sections = [{ id: 'qa-coupe', name: 'Q', a: { x: 16, z: 4 }, b: { x: -2, z: 4 } }]; window.__editor().changed(); return { f: p.rooms.find((r) => r.name === 'Chambre 1').windows[0].id } })
    await choisir(ids.f)
    const p0 = await lire()
    await pg.evaluate(() => { const i = document.querySelector('#oW'); i.value = ''; i.dispatchEvent(new Event('change')) })
    if ((await lire()) !== p0) problems.push(`${s} : vider la largeur d'une fenêtre la change`)
    for (const [sel, id, dx, dy, nom] of [['[data-oh="move"]', ids.f, 18, 18, '04b-plan-fenetre-tiree'], ['[data-oh="s1"]', ids.f, 14, 14, '04c-plan-fenetre-elargie'], ['[data-sh="m"]', 'qa-coupe', 0, 30, '04d-plan-coupe-tiree']]) {
      await choisir(id); await tirer(sel, dx, dy, nom)
      if ((await lire()) === p0) problems.push(`${s} : tirer ${sel} ne change rien`)
      await annuler()
      if ((await lire()) !== p0) problems.push(`${s} : annuler ne remet pas ${sel}`)
    }
    await pg.evaluate(() => { const e = window.__editor(); e.select(null); e.project().sections = []; e.changed() })
  }
  // porte-fenêtre : posée à la place d'une fenêtre, imposte ajoutée, vue en 3D, comptée à part, puis annulée
  {
    const pf = () => pg.evaluate(() => { const e = window.__editor(), p = e.project(), id = e.selected, o = p.rooms.flatMap((r) => r.doors).find((d) => d.id === id); return o && { id, w: o.width, h: o.height, ...p.openingProps?.[id]?.french } })
    await pg.evaluate(() => { const e = window.__editor(), r = e.project().rooms.find((x) => x.name === 'Chambre 2'); e.select(r.windows[0].id); e.deleteSelected(); e.fit() })
    await click('.tool[data-cat="french"]')
    const q = await pg.evaluate(() => { const m = window.__editor().svg.getScreenCTM(); return { x: m.a * 11.5 + m.e, y: m.f } })
    await pg.mouse.click(q.x, q.y); await wait(300); await shot('04e-plan-porte-fenetre')
    const a = await pf()
    if (!a || Math.abs(a.w - 1.4) > 0.01 || !a.panel) problems.push(`${s} : la porte-fenêtre n'est pas posée (${JSON.stringify(a)})`)
    else {
      await click('#oTr'); await wait(200)
      const c = await pf()
      if (!(c.transom > 0.2) || !(c.h > a.h)) problems.push(`${s} : l'imposte ne s'ajoute pas (${JSON.stringify(c)})`)
      await click('.tabs button[data-tab="view3d"]'); await wait(1500)
      await pg.evaluate((i) => { window.__v3d.onOpPick(i) }, a.id); await wait(300); await click('.e3d-bar [data-a="zoom"]'); await wait(900); await shot('10d0-3d-porte-fenetre')
      await click('.e3d-bar [data-a="ok"]'); await pg.evaluate(() => { const v = window.__v3d; v.show(v.project, true) }); await click('.tabs button[data-tab="metres"]'); await wait(300)
      if (!(await pg.evaluate(() => [...document.querySelectorAll('#tab-metres td')].some((t) => t.textContent === 'PF1')))) problems.push(`${s} : la porte-fenêtre manque au tableau des menuiseries`)
      await click('.tabs button[data-tab="plan"]'); await wait(300)
    }
    for (let i = 0; i < 3; i++) { await click('#undoBtn'); await wait(100) }
    if (await pg.evaluate(() => { const r = window.__editor().project().rooms.find((x) => x.name === 'Chambre 2'); return r.windows.length !== 1 || r.doors.some((d) => d.width > 1.3) })) problems.push(`${s} : annuler ne retire pas la porte-fenêtre`)
    await pg.evaluate(() => window.__editor().select(null))
  }
  if (s === 'phone' || s === 'tabp') { await click('#addFab'); await shot('05-ajouter'); await pg.keyboard.press('Escape'); await pg.reload({ waitUntil: 'networkidle0' }); await wait(800) }
  // meuble sur le plan : tirer un côté, tourner, mesure impossible refusée
  {
    const f = () => pg.evaluate(() => { const x = window.__editor().project().furniture.find((q) => q.id === window.__editor().selected); return x && { w: x.w, d: x.d, h: x.h, rot: x.rot } })
    await pg.evaluate(() => window.__editor().select(window.__editor().project().furniture.find((x) => x.type === 'dining_table').id)); await shot('02b-plan-meuble')
    const pull = async (h, dx, dy, name) => {
      const k = await (await pg.$(`[data-fh="${h}"]`)).boundingBox(), x = k.x + k.width / 2, y = k.y + k.height / 2
      await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + dx, y + dy, { steps: 5 }); await wait(150); await shot(name); await pg.mouse.up(); await wait(200)
    }
    const a = await f()
    await pull('s1', 25, 0, '02c-plan-meuble-tire'); const c = await f()
    if (!(c.w > a.w) || c.d !== a.d) problems.push(`${s} : tirer un côté du meuble sur le plan ne change pas sa largeur`)
    await pull('r', -20, 30, '02d-plan-meuble-tourne')
    if ((await f()).rot === a.rot) problems.push(`${s} : la poignée ronde ne tourne pas le meuble sur le plan`)
    await click('#undoBtn'); await click('#undoBtn'); await wait(200)
    await pg.keyboard.press('Escape')
  }
  // plusieurs éléments : choisis un par un, tirés ensemble sur le plan, écarts gardés, puis annulés
  const groupe = () => pg.evaluate(() => { const e = window.__editor(); return { n: e.multi.length, f: e.project().furniture.map((x) => [x.id, x.x, x.z]) } })
  const ecarts = (a, b) => b.f.map(([, x, z], i) => [x - a.f[i][1], z - a.f[i][2]]).filter(([x, z]) => Math.hypot(x, z) > 1e-6)
  const memes = (l) => l.every(([x, z]) => Math.hypot(x - l[0][0], z - l[0][1]) < 2e-3)
  {
    const lieu = (type) => pg.evaluate((t) => { const e = window.__editor(), f = e.project().furniture.find((x) => x.type === t), m = e.svg.getScreenCTM(); return { x: m.a * f.x + m.e, y: m.d * f.z + m.f } }, type)
    await pg.evaluate(() => { const e = window.__editor(); e.select(null); e.fit() })
    await click('#multiBtn')
    for (const t of ['sofa', 'coffee_table']) { const q = await lieu(t); await pg.mouse.click(q.x, q.y); await wait(350) }
    const a = await groupe(), q = await lieu('sofa')
    if (a.n !== 2) problems.push(`${s} : « Plusieurs » choisit ${a.n} élément(s) au lieu de 2`)
    await pg.mouse.move(q.x, q.y); await pg.mouse.down(); await pg.mouse.move(q.x + 25, q.y + 12, { steps: 5 }); await shot('02e-plan-groupe'); await pg.mouse.up(); await wait(200)
    const d = ecarts(a, await groupe())
    if (d.length !== 2 || !memes(d)) problems.push(`${s} : le groupe ne se déplace pas d'un bloc sur le plan (${JSON.stringify(d)})`)
    await click('#undoBtn'); await wait(200)
    if (ecarts(a, await groupe()).length) problems.push(`${s} : annuler ne remet pas le groupe en place`)
    // un mur, une fenêtre d'un mur qui reste en place et un meuble
    const archi = () => pg.evaluate(() => { const p = window.__editor().project(); return JSON.stringify([p.rooms, p.furniture, p.equipments, p.networks, p.niches]) }), p0 = await archi()
    await pg.evaluate(() => { const e = window.__editor(), p = e.project(), r = p.rooms[0]; e.setGroup([r.walls[1].id, r.windows[0].id, p.furniture.find((x) => x.type === 'sofa').id], true) })
    const c = await (await pg.$('[data-gm]')).boundingBox(), cx = c.x + c.width / 2, cy = c.y + c.height / 2
    await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 12, cy + 6, { steps: 5 }); await shot('02e-plan-groupe-murs'); await pg.mouse.up(); await wait(200)
    if ((await archi()) === p0) problems.push(`${s} : un groupe avec un mur et une fenêtre ne bouge pas`)
    await click('#undoBtn'); await wait(200)
    if ((await archi()) !== p0) problems.push(`${s} : annuler ne remet pas le groupe avec un mur en place`)
    await click('.ins-close')
  }
  // flèches du clavier : 1 cm par appui, 10 cm avec Maj, un seul « Annuler » par touche ; copie d'une seule prise
  {
    const etat = () => pg.evaluate(() => { const e = window.__editor(), p = e.project(); return JSON.stringify([p.rooms, p.furniture, p.equipments, p.networks, p.sections, p.niches]) })
    const pos = () => pg.evaluate(() => { const e = window.__editor(), p = e.project(), q = [...p.furniture, ...p.equipments].find((x) => x.id === e.selected); return q && { x: q.x, z: q.z } })
    const choisir = (f) => pg.evaluate((k) => { const e = window.__editor(), p = e.project(); e.select({ meuble: () => p.furniture.find((x) => x.type === 'sofa'), porte: () => p.rooms.flatMap((r) => r.doors)[0], mur: () => p.rooms[0].walls[0], prise: () => p.equipments.find((x) => x.type.startsWith('socket')), piece: () => p.rooms[1], circuit: () => p.networks.find((x) => x.layer === 'elec') }[k]().id) }, f)
    await choisir('meuble')
    const e0 = await etat(), a = await pos()
    await pg.keyboard.press('ArrowRight'); await pg.keyboard.down('Shift'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.up('Shift')
    const b = await pos()
    if (Math.abs(b.x - a.x - 0.01) > 1e-6 || Math.abs(b.z - a.z - 0.1) > 1e-6) problems.push(`${s} : les flèches déplacent le meuble de ${b.x - a.x}, ${b.z - a.z}`)
    await click('#undoBtn'); await click('#undoBtn'); await wait(150)
    if ((await etat()) !== e0) problems.push(`${s} : annuler ne défait pas les flèches`)
    for (const k of ['porte', 'mur', 'piece', 'circuit']) {
      await choisir(k)
      for (const t of ['ArrowRight', 'ArrowDown']) { await pg.keyboard.down(t); await pg.keyboard.down(t); await pg.keyboard.down(t); if (t === 'ArrowDown') await shot(`02f-fleches-${k}`); await pg.keyboard.up(t) }
      if ((await etat()) === e0) problems.push(`${s} : les flèches ne déplacent pas : ${k}`)
      for (let i = 0; i < 2 && (await etat()) !== e0; i++) { await click('#undoBtn'); await wait(100) }
      if ((await etat()) !== e0) problems.push(`${s} : annuler ne remet pas après les flèches : ${k}`)
    }
    const elec = await pg.evaluate(() => document.querySelector('#elecBtn').classList.contains('on'))
    if (!elec) await click('#elecBtn')
    await choisir('prise'); const c = await pos()
    await pg.evaluate(() => document.querySelector('#oDup').click()); await wait(200); await shot('02g-prise-dupliquee')
    const d = await pos()
    if (!d || Math.hypot(d.x - c.x, d.z - c.z) < 0.1) problems.push(`${s} : la prise n'est pas dupliquée à côté`)
    await click('#undoBtn'); await wait(150)
    await choisir('circuit'); await pg.evaluate(() => document.querySelector('#oDup').click()); await wait(200); await shot('02h-circuit-duplique')
    await click('#undoBtn'); await wait(150)
    if ((await etat()) !== e0) problems.push(`${s} : annuler ne retire pas la copie`)
    if (!elec) await click('#elecBtn')
    await pg.evaluate(() => window.__editor().select(null))
  }
  const switchX = () => pg.evaluate(() => Math.round(document.querySelector('.tabs button[data-tab="view3d"]').getBoundingClientRect().x))
  const xPlan = await switchX()
  await click('.tabs button[data-tab="view3d"]'); await wait(2500); await shot('10-3d')
  if (await switchX() !== xPlan) problems.push(`${s} : le sélecteur Plan / 3D change de place entre les deux vues`)
  // le même groupe dans la 3D : la croix déplace tout, puis annulation
  {
    await click('#v3dMulti'); await wait(200)
    await pg.evaluate(() => { const v = window.__v3d; for (const t of ['sofa', 'coffee_table']) v.onAdd(v.project.furniture.find((f) => f.type === t).id) })
    await wait(300)
    const a = await groupe(), k = await (await pg.$('.g3d .e3d-h')).boundingBox()
    await pg.mouse.move(k.x + 22, k.y + 22); await pg.mouse.down(); await pg.mouse.move(k.x + 42, k.y + 26, { steps: 5 }); await wait(250); await shot('10a-3d-groupe'); await pg.mouse.up(); await wait(300)
    const d = ecarts(a, await groupe())
    if (d.length !== 2 || !memes(d)) problems.push(`${s} : le groupe ne se déplace pas d'un bloc dans la 3D (${JSON.stringify(d)})`)
    await click('.g3d [data-a="undo"]'); await wait(300)
    if (ecarts(a, await groupe()).length) problems.push(`${s} : annuler ne remet pas le groupe en place dans la 3D`)
    await click('.g3d [data-a="ok"]'); await wait(200)
    if (await pg.evaluate(() => window.__group3d.active)) problems.push(`${s} : OK ne ferme pas le choix de plusieurs éléments`)
  }
  // vue double sur ordinateur et tablette : la sélection et les modifications passent d'un côté à l'autre
  if (s !== 'phone') {
    await click('.tabs button[data-tab="split"]'); await wait(1500); await shot('06-double')
    if (await switchX() !== xPlan) problems.push(`${s} : le sélecteur Plan / 3D change de place dans la vue double`)
    const target = (sel) => pg.evaluate((q) => {
      for (const e of document.querySelectorAll('#planHost ' + q)) {
        const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2
        if (e.contains(document.elementFromPoint(x, y))) return { x, y, id: e.closest('[data-id]').dataset.id }
      }
    }, sel)
    for (const [name, sel] of [['mur', '.wall polygon'], ['meuble', '.furn']]) {
      const t = await target(sel)
      if (!t) { problems.push(`${s} : vue double : aucun ${name} à toucher sur le plan`); continue }
      await pg.mouse.click(t.x, t.y)
      const hi = await pg.evaluate(() => ({ id: window.__v3d.hiId, n: window.__v3d.hiSaved.size }))
      if (hi.id !== t.id || !hi.n) problems.push(`${s} : vue double : le ${name} touché sur le plan ne change pas de couleur en 3D`)
      await shot(`06-double-plan-${name}`)
      await pg.keyboard.press('Escape')
    }
    const at = await pg.evaluate(() => {
      const f = window.__editor().project().furniture.find((x) => x.type === 'sofa'), v = window.__v3d
      const r = v.renderer.domElement.getBoundingClientRect(), a = f.rot * Math.PI / 180
      // un point du canapé qu'aucun réseau ne cache : un câble devant est choisi d'abord, c'est voulu
      for (const k of [0, -0.2, 0.2, -0.35, 0.35]) {
        const q = v.controls.target.clone().set(f.x + Math.cos(a) * f.w * k, (f.y ?? 0) + f.h / 2, f.z + Math.sin(a) * f.w * k).project(v.camera)
        const at = { id: f.id, x: r.x + (q.x + 1) / 2 * r.width, y: r.y + (1 - q.y) / 2 * r.height }
        const top = v.pickAny(at.x, at.y); v.lastPick = null
        if (top === f.id) return at
      }
      return { id: f.id, x: r.x + 1, y: r.y + 1 }
    })
    await pg.mouse.click(at.x, at.y)
    if (await pg.evaluate(() => window.__editor().selected) !== at.id) problems.push(`${s} : vue double : le canapé touché en 3D n'est pas sélectionné sur le plan`)
    await shot('06-double-3d-canape')
    await pg.keyboard.press('Escape')
    await click('.tabs button[data-tab="view3d"]'); await wait(500)
  }
  // fiche d'un mur : on touche le centre des murs jusqu'à l'ouvrir
  {
    const cv = await pg.$('#view3dHost canvas'), bb = await cv.boundingBox()
    let open = false
    for (let fy = 0.35; fy < 0.75 && !open; fy += 0.05) for (let fx = 0.3; fx < 0.7 && !open; fx += 0.05) {
      await pg.mouse.click(bb.x + bb.width * fx, bb.y + bb.height * fy); await wait(120)
      open = await pg.evaluate(() => document.querySelector('#wallSheet')?.classList.contains('show'))
      // une ouverture touchée au passage : on la relâche et on reprend la vue de départ
      if (!open) await pg.evaluate(() => { const v = window.__v3d; if (window.__edit3d?.active || window.__furn3d?.active) { v.onOpPick(null); v.show(v.project, true) } })
    }
    if (!open) problems.push(`${s} : la fiche du mur ne s'ouvre pas en touchant un mur`)
    else { await shot('10b-3d-fiche-mur'); await click('#wallSheet .ws-x') }
  }
  // correction d'une fenêtre en 3D : tirer un bord, taper une largeur, annuler
  {
    const largeur = () => pg.evaluate(() => { const v = window.__v3d, id = window.__qaWin; return v.project.rooms.flatMap((r) => r.windows).find((w) => w.id === id)?.width })
    await pg.evaluate(() => { const v = window.__v3d; v.show(v.project, true); window.__qaWin = v.project.rooms.find((r) => r.name === 'Chambre 1').windows[0].id; v.onOpPick(window.__qaWin) })
    await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200); await shot('10d-3d-fenetre')
    const w0 = await largeur(), hb = await (await pg.$('.e3d-h.s1')).boundingBox()
    await pg.mouse.move(hb.x + 22, hb.y + 22); await pg.mouse.down(); await pg.mouse.move(hb.x + 62, hb.y + 22, { steps: 5 }); await wait(200)
    await shot('10e-3d-fenetre-tiree'); await pg.mouse.up(); await wait(300)
    const w1 = await largeur()
    if (!(w1 > w0 + 0.03)) problems.push(`${s} : tirer le bord d'une fenêtre ne l'élargit pas (${w0} puis ${w1})`)
    await click('.e3d-c.w'); await wait(200)
    if (await pg.$('.e3d-in')) { await pg.keyboard.type('95'); await shot('10f-3d-mesure'); await pg.keyboard.press('Enter') }
    else { for (const k of ['9', '5']) await click(`.e3d-pad [data-n="${k}"]`); await shot('10f-3d-mesure'); await click('.e3d-pad [data-n="ok"]') }
    await wait(300)
    const w2 = await largeur()
    if (Math.abs(w2 - 0.95) > 1e-6) problems.push(`${s} : largeur tapée 95 cm, obtenue ${w2}`)
    await click('.e3d-bar [data-a="undo"]'); await wait(200); await click('.e3d-bar [data-a="undo"]'); await wait(300)
    const w3 = await largeur()
    if (Math.abs(w3 - w0) > 1e-6) problems.push(`${s} : annuler ne rend pas la largeur de départ (${w0} puis ${w3})`)
    await click('.e3d-bar [data-a="ok"]'); await wait(200)
    if (await pg.evaluate(() => window.__edit3d.active)) problems.push(`${s} : OK ne ferme pas la correction`)
  }
  // correction d'un mur en 3D : déplacer la cloison, la faire pivoter, la redresser, annuler
  {
    const etat = () => pg.evaluate(() => { const w = window.__v3d.project.rooms.flatMap((r) => r.walls).find((x) => x.id === window.__qaMur); return [w.transform[12], w.transform[14], w.width, w.transform[0]].map((v) => +v.toFixed(4)).join() })
    await pg.evaluate(() => {
      const v = window.__v3d, r = v.project.rooms.find((x) => x.name === 'Chambre 1')
      v.show(v.project, true)
      const next = v.project.rooms.find((x) => x.name === 'Chambre 2').walls
      window.__qaMur = r.walls.find((w) => next.some((k) => Math.hypot(k.transform[12] - w.transform[12], k.transform[14] - w.transform[14]) < 0.3)).id
      v.onWallPick(window.__qaMur)
    })
    await wait(300); await click('.ws-move'); await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200); await shot('10g-3d-mur')
    const m0 = await etat()
    const tirer = async (h, dx, dy, nom) => {
      const q = await (await pg.$(`.e3d-h[data-w="${h}"]`)).boundingBox()
      await pg.mouse.move(q.x + 22, q.y + 22); await pg.mouse.down(); await pg.mouse.move(q.x + 22 + dx, q.y + 22 + dy, { steps: 5 }); await wait(200)
      await shot(nom); await pg.mouse.up(); await wait(400)
    }
    await tirer('m', 30, 14, '10h-3d-mur-deplace')
    const m1 = await etat()
    if (m1 === m0) problems.push(`${s} : tirer la croix ne déplace pas la cloison`)
    await tirer('r1', 34, 16, '10i-3d-mur-pivote')
    if (await pg.$('.w3d [data-a="straight"]')) { await click('.w3d [data-a="straight"]'); await wait(400) } else problems.push(`${s} : la cloison ne pivote pas`)
    if (await pg.$('.w3d [data-a="straight"]')) problems.push(`${s} : « Redresser » laisse la cloison de travers`)
    for (let i = 0; i < 3; i++) { await click('.w3d [data-a="undo"]'); await wait(250) }
    if ((await etat()) !== m0) problems.push(`${s} : annuler ne remet pas la cloison en place`)
    if (await pg.$('[data-overlap], #cleanWalls')) problems.push(`${s} : la démo signale à tort des pièces qui se recouvrent ou des petits murs`)
    // un bout tiré : seul, puis avec ses voisins ; vers le milieu du mur pour le raccourcir
    const murs = () => pg.evaluate(() => Object.fromEntries(window.__v3d.project.rooms.flatMap((r) => r.walls.map((w) => [w.id, [w.transform[12], w.transform[14], w.width].map((v) => +v.toFixed(3)).join()]))))
    const loin = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k])
    const bout = async (nom) => {
      const vu = async (h) => { const e = await pg.$(`.e3d-h[data-w="${h}"]`); return (await e.evaluate((x) => x.style.visibility !== 'hidden')) ? e.boundingBox() : null }
      const a = await vu('e0') ?? await vu('r0'), h = (await vu('e1')) ? 'e1' : 'e0', b = await vu(h), c = h === 'e1' ? a : await vu('m')
      if (b && c) await tirer(h, (c.x - b.x) * 0.15, (c.y - b.y) * 0.15, nom)
    }
    const avant = await murs()
    await bout('10i2-3d-mur-seul')
    const seul = loin(avant, await murs())
    if (!seul.length || seul.length > 3) problems.push(`${s} : « Ce mur seul » change ${seul.length} murs`)
    await click('.w3d [data-a="undo"]'); await wait(300); await click('.w3d [data-mode="0"]'); await wait(200)
    await bout('10i3-3d-mur-voisins')
    if (loin(avant, await murs()).length <= seul.length) problems.push(`${s} : « Avec ses voisins » n'emmène pas les murs voisins`)
    await click('.w3d [data-a="undo"]'); await wait(300); await click('.w3d [data-mode="1"]'); await wait(200)
    if (loin(avant, await murs()).length) problems.push(`${s} : annuler ne remet pas le mur raccourci`)
    await click('.w3d [data-a="ok"]'); await wait(200)
  }
  // murs : partie supprimée puis annulée, cloison ajoutée et raccordée (la pièce se partage), mur supprimé puis annulé
  {
    const lire = () => pg.evaluate(() => JSON.stringify(window.__v3d.project.rooms))
    const calme = async () => { await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200) }
    const fermer = async () => { const x = await pg.$('.toast .ne-x'); if (x) { await x.evaluate((b) => b.click()); await wait(100) } }
    const annuler = async () => { await click('.toast .btn'); await wait(400) }
    const r0 = await lire()
    // le mur le plus long sans ouverture
    const mur = await pg.evaluate(() => { const p = window.__v3d.project, l = p.rooms.flatMap((r) => r.walls.filter((w) => ![...r.doors, ...r.windows, ...r.openings].some((o) => { const m = w.transform, dx = o.transform[12] - m[12], dz = o.transform[14] - m[14]; return Math.abs(dx * m[0] + dz * m[2]) < w.width / 2 + 0.2 && Math.abs(-dx * m[2] + dz * m[0]) < 0.4 }))); return l.sort((a, b) => b.width - a.width)[0].id })
    const ouvrir = async () => { await pg.evaluate((id) => { window.__v3d.lastAt = null; window.__v3d.onWallPick(id) }, mur); await wait(300) }
    await ouvrir(); await click('.ws-move'); await calme()
    await click('.w3d [data-a="part"]'); await wait(300); await shot('10m-3d-mur-partie')
    await click('.w3d [data-a="cut"]'); await wait(500); await shot('10n-3d-mur-coupe')
    if ((await lire()) === r0) problems.push(`${s} : « Supprimer » ne retire pas la partie du mur`)
    await annuler()
    if ((await lire()) !== r0) problems.push(`${s} : annuler ne remet pas la partie du mur`)
    await fermer(); await ouvrir(); await click('.ws-move'); await calme(); await click('.w3d [data-a="dup"]'); await calme(); await shot('10m2-3d-mur-double')
    if ((await pg.evaluate(() => window.__v3d.project.rooms.flatMap((r) => r.walls.filter((w) => w.free)).length)) !== 1) problems.push(`${s} : « Dupliquer » n'ajoute pas une copie du mur`)
    await annuler(); if ((await lire()) !== r0) problems.push(`${s} : annuler ne retire pas la copie du mur`)
    await fermer(); await ouvrir(); await click('[data-add3d="wall"]'); await calme(); await shot('10o-3d-cloison-ajoutee')
    if (!(await pg.$('.w3d [data-a="join"]'))) problems.push(`${s} : pas de bouton « Raccorder » sur une cloison libre`)
    else { await click('.w3d [data-a="join"]'); await wait(600); await shot('10p-3d-cloison-raccordee'); if (await pg.evaluate(() => window.__v3d.project.rooms.some((r) => r.walls.some((w) => w.free)))) console.log(`${s} : la cloison raccordée ne ferme pas la pièce (information)`) }
    await fermer(); await click('.w3d [data-a="del"]'); await wait(500); await fermer()
    for (let i = 0; i < 4 && (await lire()) !== r0; i++) { await pg.keyboard.down('Control'); await pg.keyboard.press('z'); await pg.keyboard.up('Control'); await wait(300) }
    if ((await lire()) !== r0) problems.push(`${s} : annuler ne remet pas les murs d'origine`)
    await pg.evaluate(() => window.__wall3d.active && document.querySelector('.w3d [data-a="ok"]').click()); await wait(200)
  }
  // pièce entière : déplacée, tournée, dupliquée, puis tout est annulé
  {
    const lire = () => pg.evaluate(() => { const p = window.__v3d.project; return JSON.stringify([p.rooms, p.furniture, p.equipments, p.networks]) })
    const calme = async () => { await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200) }
    const r0 = await lire()
    const piece = await pg.evaluate(() => { const v = window.__v3d, r = v.project.rooms.find((x) => /chambre/i.test(x.name)) ?? v.project.rooms[0]; v.onWallPick(r.walls[0].id); return r.id })
    await wait(300); await click('.ws-room'); await calme(); await shot('10t-3d-piece')
    const tirer = async (k, dx, dy, nom) => {
      const q = await (await pg.$(`.r3d [data-r="${k}"]`)).boundingBox(), x = q.x + q.width / 2, y = q.y + q.height / 2, a = await lire()
      await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + dx, y + dy, { steps: 4 }); await wait(300); await shot(nom); await pg.mouse.up(); await wait(400)
      if ((await lire()) === a) problems.push(`${s} : ${nom} ne change rien`)
    }
    await tirer('move', 40, -30, '10t2-3d-piece-deplacee')
    await tirer('turn', -20, 36, '10t3-3d-piece-tournee')
    await click('.r3d [data-a="undo"]'); await wait(300); await click('.r3d [data-a="undo"]'); await wait(300)
    if ((await lire()) !== r0) problems.push(`${s} : annuler ne remet pas la pièce en place`)
    await click('.r3d [data-a="dup"]'); await calme(); await shot('10t4-3d-piece-double')
    if ((await pg.evaluate((id) => window.__v3d.project.rooms.length - window.__v3d.project.rooms.findIndex((r) => r.id === id), piece)) < 2) problems.push(`${s} : « Dupliquer » ne copie pas la pièce`)
    await click('.toast .btn'); await wait(400)
    if ((await lire()) !== r0) problems.push(`${s} : annuler ne retire pas la copie de la pièce`)
    await pg.evaluate(() => window.__room3d.active && document.querySelector('.r3d [data-a="ok"]').click()); await wait(200)
  }
  // sortie d'évacuation : du sol au mur, tirée le long du mur, puis annulée ; nourrice : ajouter un départ
  {
    const sortie = () => pg.evaluate(() => { const e = window.__v3d.project.equipments.find((x) => x.type === 'drain_out'); return { mount: e.mount, x: +e.x.toFixed(3), z: +e.z.toFixed(3), h: e.h } })
    const voir = (type) => pg.evaluate((t) => { const v = window.__v3d; v.onTechPick(v.project.equipments.find((x) => x.type === t).id) }, type)
    const calme = async () => { await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200) }
    const e0 = await sortie()
    await voir('drain_out'); await calme(); await shot('10j-3d-sortie-sol')
    await click('.q3d [data-a="wall"]'); await wait(400)
    const e1 = await sortie()
    if (e1.mount !== 'wall' || !(e1.h > 0)) problems.push(`${s} : la sortie d'évacuation ne passe pas sur le mur`)
    const q = await (await pg.$('.q3d .e3d-h')).boundingBox()
    await pg.mouse.move(q.x + 22, q.y + 22); await pg.mouse.down(); await pg.mouse.move(q.x + 72, q.y - 18, { steps: 5 }); await wait(300)
    await shot('10k-3d-sortie-mur'); await pg.mouse.up(); await wait(400)
    const e2 = await sortie()
    if (e2.x === e1.x && e2.z === e1.z && e2.h === e1.h) problems.push(`${s} : tirer la croix ne déplace pas la sortie d'évacuation`)
    const cl = await pg.evaluate(() => window.__clashes(false).length)
    for (let i = 0; i < 2; i++) { await click('.q3d [data-a="undo"]'); await wait(300) }
    if (JSON.stringify(await sortie()) !== JSON.stringify(e0)) problems.push(`${s} : annuler ne remet pas la sortie d'évacuation en place`)
    if (cl > 0) console.log(`${s} : ${cl} croisement(s) pendant le déplacement libre de la sortie (information)`)
    await click('.q3d [data-a="ok"]'); await wait(200)
    await pg.evaluate(() => { const p = window.__v3d.project; p.equipments.push({ id: 'qa-nourrice', layer: 'plumb', type: 'manifold_cold', x: 14.9, z: 7, h: 1.1, outs: 4 }); window.__v3d.show(p, true) })
    await voir('manifold_cold'); await calme(); await click('.q3d [data-a="more"]'); await wait(400); await shot('10l-3d-nourrice')
    if (await pg.evaluate(() => window.__v3d.project.equipments.find((x) => x.id === 'qa-nourrice').outs) !== 5) problems.push(`${s} : « + » n'ajoute pas de départ à la nourrice`)
    await click('.q3d [data-a="del"]'); await wait(400)
    if (await pg.evaluate(() => window.__eq3d.active)) problems.push(`${s} : la nourrice supprimée reste choisie`)
  }
  // équipements et tracés : tirés, mesure hors limites, point ajouté, tout annulé
  {
    const calme = async () => { await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200) }
    const etat = () => pg.evaluate(() => { const p = window.__v3d.project; return JSON.stringify([p.equipments, p.networks]) })
    const tire = async (sel, dx, dy, nom) => {
      const q = await (await pg.$(sel)).boundingBox()
      await pg.mouse.move(q.x + 22, q.y + 22); await pg.mouse.down(); await pg.mouse.move(q.x + 22 + dx, q.y + 22 + dy, { steps: 5 }); await wait(250)
      if (nom) await shot(nom)
      await pg.mouse.up(); await wait(300)
    }
    const e0 = await etat()
    let n = 0
    for (const t of ['socket', 'light_ceiling', 'water_heater', 'sink']) {
      const e = () => pg.evaluate((t) => window.__v3d.project.equipments.find((x) => x.type === t), t)
      const a = await e()
      await pg.evaluate((id) => window.__v3d.onTechPick(id), a.id); await calme()
      await tire('.q3d .e3d-h.move', 40, -20, `10q-3d-${t}`); n++
      const c = await e()
      if (Math.hypot(a.x - c.x, a.z - c.z) < 0.02 && a.h === c.h) problems.push(`${s} : ${t} ne se déplace pas en 3D`)
      if (t === 'socket') {
        await click('.q3d .e3d-c.b'); await wait(200)
        if (await pg.$('.q3d .e3d-in')) { await pg.keyboard.type('900'); await pg.keyboard.press('Enter') }
        else for (const k of ['9', '0', '0', 'ok']) await click(`.q3d .e3d-pad [data-n="${k}"]`)
        await wait(300); n++
        if (!((await e()).h <= 5.001)) problems.push(`${s} : une prise monte au-dessus du plafond (${(await e()).h} m)`)
      }
      await click('.q3d [data-a="ok"]'); await wait(150)
    }
    const id = await pg.evaluate(() => window.__v3d.project.networks.find((x) => x.type === 'drain').id)
    const pts = () => pg.evaluate((id) => window.__v3d.project.networks.find((x) => x.id === id).points.map((q) => [q.x, q.z]), id)
    await pg.evaluate((id) => window.__v3d.onTechPick(id), id); await calme(); await shot('10r-3d-trace')
    const p0 = await pts()
    await click('.n3d [data-a="add"]'); await wait(300); n++
    if ((await pts()).length !== p0.length + 1) problems.push(`${s} : « Point » n'ajoute pas de point au tracé`)
    const p1 = await pts()
    await tire('.n3d .e3d-h.nv.sel', 25, 40, '10s-3d-trace-tire'); n++
    if (JSON.stringify(await pts()) === JSON.stringify(p1)) problems.push(`${s} : tirer un point ne modifie pas le tracé`)
    for (let i = 0; i < n; i++) { await click('.n3d [data-a="undo"]'); await wait(150) }
    if ((await etat()) !== e0) problems.push(`${s} : annuler ne remet pas les équipements et les tracés en place`)
    await click('.n3d [data-a="ok"]'); await wait(150)
    await pg.evaluate(() => { const v = window.__v3d; v.show(v.project, true) })
  }
  // meuble : élément suspendu isolé par le scan, tiré vers le bas, changé en colonne de fours, hauteur tapée, annulé
  {
    const etat = () => pg.evaluate(() => window.__v3d.project.furniture.filter((f) => f.id === 'qa-haut' || f.type === 'counter').map((f) => [f.type, ...[f.x, f.z, f.w, f.d, f.h, f.y ?? 0].map((v) => +v.toFixed(3))].join(' ')).join(' | '))
    const meuble = () => pg.evaluate(() => { const f = window.__v3d.project.furniture.find((x) => x.id === 'qa-haut'); return f && { type: f.type, h: f.h, y: f.y ?? 0, d: f.d } })
    const calme = async () => { await wait(300); await pg.waitForFunction(() => !window.__v3d.flying); await wait(200) }
    await pg.evaluate(() => {
      const v = window.__v3d
      v.project.furniture.push({ id: 'qa-haut', type: 'wall_cabinet', x: 3.83, z: 6.815, w: 0.6, d: 0.37, h: 0.7, rot: 180, y: 1.45 })
      window.__furn3d.on.commit(); v.show(v.project, true); v.onFurnPick('qa-haut')
    })
    await calme(); await shot('10m-3d-meuble')
    const f0 = await etat(), m0 = await meuble()
    const q = await (await pg.$('.f3d .e3d-h.y0')).boundingBox()
    await pg.mouse.move(q.x + 22, q.y + 22); await pg.mouse.down(); await pg.mouse.move(q.x + 22, q.y + 62, { steps: 5 }); await wait(250)
    await shot('10n-3d-meuble-tire'); await pg.mouse.up(); await wait(300)
    const m1 = await meuble()
    if (!(m1.h > m0.h + 0.05) || Math.abs(m1.y + m1.h - m0.y - m0.h) > 1e-6) problems.push(`${s} : tirer le bas du meuble ne l'agrandit pas vers le bas`)
    // monter : la position change, pas les dimensions
    {
      const l = await (await pg.$('.f3d .e3d-h.lift')).boundingBox()
      await pg.mouse.move(l.x + 22, l.y + 22); await pg.mouse.down(); await pg.mouse.move(l.x + 22, l.y - 8, { steps: 5 }); await wait(250)
      await shot('10n2-3d-meuble-monte'); await pg.mouse.up(); await wait(300)
      const m = await meuble()
      if (!(m.y > m1.y + 0.03) || Math.abs(m.h - m1.h) > 1e-6 || Math.abs(m.d - m1.d) > 1e-6) problems.push(`${s} : la poignée de hauteur ne monte pas le meuble (${JSON.stringify(m1)} puis ${JSON.stringify(m)})`)
      await click('.f3d [data-a="undo"]'); await wait(250)
    }
    // croix tirée loin vers le haut : le meuble reste sur son mur ; angle libre, puis annulation
    {
      const c = await (await pg.$('.f3d .e3d-h.move')).boundingBox(), pos = () => pg.evaluate(() => { const f = window.__v3d.project.furniture.find((x) => x.id === 'qa-haut'); return { x: f.x, z: f.z, rot: f.rot, y: f.y } })
      const a = await pos()
      await pg.mouse.move(c.x + 22, c.y + 22); await pg.mouse.down(); await pg.mouse.move(c.x + 22, 90, { steps: 6 }); await wait(250); await pg.mouse.up(); await wait(300)
      const m = await pos()
      if (Math.abs(m.z - a.z) > 0.01 || m.rot !== a.rot || !(m.y > a.y)) problems.push(`${s} : la croix tirée vers le haut éloigne le meuble de son mur (${JSON.stringify(a)} puis ${JSON.stringify(m)})`)
      if (m.y !== a.y) { await click('.f3d [data-a="undo"]'); await wait(250) }
      await click('.f3d [data-a="angle"]'); await wait(200)
      if (await pg.$('.f3d .e3d-in')) { await pg.keyboard.type('215'); await shot('10n3-3d-meuble-angle'); await pg.keyboard.press('Enter') }
      else { await shot('10n3-3d-meuble-angle'); for (const k of ['2', '1', '5', 'ok']) await click(`.f3d .e3d-pad [data-n="${k}"]`) }
      await wait(300)
      if ((await pos()).rot !== 215) problems.push(`${s} : angle tapé 215°, obtenu ${(await pos()).rot}`)
      await shot('10n4-3d-meuble-tourne')
      await click('.f3d [data-a="undo"]'); await wait(250)
    }
    await click('.f3d [data-a="column"]'); await calme(); await shot('10o-3d-colonne')
    const m2 = await meuble()
    if (m2.type !== 'oven_column' || m2.y !== 0 || Math.abs(m2.h - 2.15) > 1e-6) problems.push(`${s} : la colonne de fours n'est pas posée au sol à la hauteur du scan (${JSON.stringify(m2)})`)
    await click('.f3d .e3d-c.h'); await wait(200)
    if (await pg.$('.f3d .e3d-in')) { await pg.keyboard.type('220'); await pg.keyboard.press('Enter') }
    else for (const k of ['2', '2', '0', 'ok']) await click(`.f3d .e3d-pad [data-n="${k}"]`)
    await wait(300)
    if (Math.abs((await meuble()).h - 2.2) > 1e-6) problems.push(`${s} : hauteur tapée 220 cm, obtenue ${(await meuble()).h}`)
    for (let i = 0; i < 3; i++) { await click('.f3d [data-a="undo"]'); await wait(250) }
    if ((await etat()) !== f0) problems.push(`${s} : annuler ne remet pas les meubles comme avant`)
    // tables : la table à manger devient ronde, puis ovale
    {
      await pg.evaluate(() => { const v = window.__v3d; v.onFurnPick(v.project.furniture.find((f) => f.type === 'coffee_table').id) }); await calme()
      const table = () => pg.evaluate(() => { const f = window.__v3d.project.furniture.find((x) => x.id === window.__furn3d.id); return { type: f.type, w: f.w, d: f.d } })
      for (const t of ['round_table', 'oval_table']) {
        await pg.select('.f3d .e3d-kind', t); await calme()
        if (t === 'round_table') {
          await click('.f3d .e3d-c.w'); await wait(200)
          if (await pg.$('.f3d .e3d-in')) { await pg.keyboard.type('130'); await pg.keyboard.press('Enter') } else for (const k of ['1', '3', '0', 'ok']) await click(`.f3d .e3d-pad [data-n="${k}"]`)
          await wait(300)
          const r = await table()
          if (r.w !== 1.3 || r.d !== 1.3) problems.push(`${s} : table ronde de 130 cm, obtenu ${JSON.stringify(r)}`)
        }
        await click('.f3d [data-a="zoom"]'); await calme(); await shot(`10p-3d-${t}`)
      }
      for (let i = 0; i < 3; i++) { await click('.f3d [data-a="undo"]'); await wait(200) }
      await pg.evaluate(() => window.__v3d.onFurnPick('qa-haut')); await calme()
    }
    await click('.f3d [data-a="del"]'); await wait(300)
    if (await meuble() || await pg.evaluate(() => window.__furn3d.active)) problems.push(`${s} : le meuble supprimé reste là`)
  }
  await click('#v3dTop'); await shot('10c-3d-dessus'); await pg.evaluate(() => { const v = window.__v3d; v.show(v.project, true) })
  await click('#v3dDims'); await shot('11-3d-cotes'); await click('#v3dDims')
  // murs transparents par défaut : le bouton et la vue doivent être d'accord
  if (!(await pg.evaluate(() => window.__v3d.xray && document.querySelector('#v3dXray').classList.contains('active')))) problems.push(`${s} : les murs ne sont pas transparents à l'ouverture de la 3D`)
  // pièces : masquer, isoler, tout réafficher, sans toucher au projet
  {
    const etat = () => pg.evaluate(() => { const v = window.__v3d, m = v.content.children.filter((o) => o.userData.floor && o.visible); return { sols: m.length, pieces: v.project.rooms.length, murs: v.content.children.filter((o) => o.userData.piece && o.visible).length, projet: JSON.stringify(v.project) } })
    const ligne = (nom, sel) => pg.evaluate((n, q) => [...document.querySelectorAll('.rl-row')].find((r) => r.querySelector('.n').textContent === n).querySelector(q).click(), nom, sel)
    const a = await etat()
    await click('#v3dRooms'); await shot('17-3d-pieces')
    await ligne('Séjour', '.rl-eye'); await shot('17b-3d-piece-masquee')
    const m = await etat()
    if (m.sols !== a.sols - 1 || m.murs >= a.murs) problems.push(`${s} : masquer le séjour ne le retire pas de la 3D`)
    await ligne('Salle de bain', '.rl-solo'); await wait(600); await shot('17c-3d-piece-isolee')
    if ((await etat()).sols !== 1) problems.push(`${s} : isoler la salle de bain laisse d'autres pièces`)
    await click('#v3dRooms'); await click('#roomChip button'); await wait(700)
    const z = await etat()
    if (z.sols !== a.sols || z.murs !== a.murs) problems.push(`${s} : « Tout afficher » ne rend pas tout le logement`)
    if (z.projet !== a.projet || m.projet !== a.projet) problems.push(`${s} : masquer une pièce modifie le projet`)
  }
  await click('#v3dFurn'); await shot('12-3d-sansmob'); await click('#v3dFurn')
  await click('#v3dXray'); await shot('13-3d-murs-pleins'); await click('#v3dXray')
  await click('.v3d-bar [data-mode="walk"]'); await wait(1000); await shot('13b-3d-visite'); await click('.v3d-bar [data-mode="orbit"]')
  await click('#v3dCut'); await shot('14-3d-coupe'); await click('#v3dCut')
  // carte de planéité (maillage simulé de la démo)
  await click('#v3dFlat'); await wait(1500)
  if (!(await pg.evaluate(() => { const c = document.querySelector('#flatCard'); return c && !c.hidden }))) problems.push(`${s} : la carte de planéité ne s'affiche pas`)
  else { await shot('14b-3d-planeite'); await click('#v3dFlat') }
  await click('#v3dAfter'); await wait(1500); await shot('15-3d-apres'); await click('#v3dAfter')
  await click('#v3dCompare'); await wait(1500); await shot('16-3d-comparer'); await click('#v3dCompare')
  await click('.tabs button[data-tab="sections"]'); await wait(800); await shot('20-coupes')
  await click('.tabs button[data-tab="metres"]'); await shot('30-metres')
  await click('.tabs button[data-tab="quote"]'); await shot('40-devis')
  await click('.tabs button[data-tab="export"]'); await shot('50-exports')
  // sauvegarde : une photo et un objet scanné reviennent sur un navigateur vidé
  {
    const importer = (txt) => pg.evaluate(async (t) => {
      window.confirm = () => true; window.alert = () => {}
      const d = new DataTransfer(), i = document.querySelector('#importInput')
      d.items.add(new File([t], 'essai.bat3d.json', { type: 'application/json' })); i.files = d.files; i.dispatchEvent(new Event('change'))
    }, txt)
    const vider = async () => {
      await pg.evaluate(async () => {
        for (const [n, st] of [['bat3d-photos', 'photo'], ['bat3d-objects', 'glb']]) await new Promise((ok, ko) => {
          const r = indexedDB.open(n, 1)
          r.onupgradeneeded = () => r.result.createObjectStore(st)
          r.onerror = () => ko(r.error)
          r.onsuccess = () => { const t = r.result.transaction(st, 'readwrite'); t.objectStore(st).clear(); t.oncomplete = () => { r.result.close(); ok() } }
        })
        localStorage.clear()
      })
      await pg.reload({ waitUntil: 'networkidle0' }); await wait(500)
    }
    const sauver = async () => {
      await click('.tabs button[data-tab="export"]')
      await pg.evaluate(() => { window.__blob = null; const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blob = b; return f.call(URL, b) } })
      await click('[data-x="json"]'); await pg.waitForSelector('.save-note', { timeout: 15000 })
      return pg.evaluate(async () => ({ txt: await window.__blob.text(), warn: !!document.querySelector('.save-note.warn') }))
    }
    const source = await pg.evaluate(async () => {
      const p = JSON.parse(JSON.stringify(window.__editor().project()))
      const u = new Uint8Array(await (await fetch('demo/fauteuil-scanne.glb')).arrayBuffer())
      let b = ''; for (let i = 0; i < u.length; i += 8192) b += String.fromCharCode(...u.subarray(i, i + 8192))
      const c = document.createElement('canvas'); c.width = c.height = 40
      return JSON.stringify({ ...p, id: 'qa-sauvegarde', name: 'Sauvegarde', objects: [{ id: 'qa-objet', name: 'Fauteuil', w: 0.8, h: 0.9, d: 0.8, glb: btoa(b) }], photos: [{ id: 'qa-photo', x: 3, z: 3, at: '2026-01-01T00:00:00Z', data: c.toDataURL('image/jpeg') }] })
    })
    const a = JSON.parse(source)
    await importer(source); await wait(1500)
    const f1 = await sauver(), j = JSON.parse(f1.txt); await pg.evaluate(() => document.querySelector('.save-note').scrollIntoView({ block: 'center' })); await shot('51-sauvegarde')
    if (f1.warn || j.photos[0].data !== a.photos[0].data || j.objects.find((o) => o.id === 'qa-objet')?.glb !== a.objects[0].glb) problems.push(`${s} : la sauvegarde ne contient pas la photo et le modèle scanné`)
    if (await pg.evaluate(() => /"(glb|data|mesh)":/.test(localStorage.getItem('bat3d.projects.v1')))) problems.push(`${s} : photos ou modèles restés dans le stockage du projet`)
    await vider(); await importer(f1.txt); await wait(1500); await shot('52-sauvegarde-restauree')
    const f2 = await sauver()
    if (f2.warn || JSON.parse(f2.txt).photos[0].data !== a.photos[0].data) problems.push(`${s} : la photo ne revient pas après import de la sauvegarde`)
    // ancienne sauvegarde, sans images : elle s'ouvre et le manque est annoncé
    for (const x of [...j.photos, ...j.objects]) { delete x.data; delete x.glb }
    delete j.backup
    await vider(); await importer(JSON.stringify(j)); await wait(1500); await shot('53-ancienne-sauvegarde')
    if (!(await pg.evaluate(() => window.__editor().project()?.id === 'qa-sauvegarde' && /incomplet/.test(document.querySelector('.toast')?.textContent ?? '')))) problems.push(`${s} : une ancienne sauvegarde ne s'ouvre pas ou ne signale pas ce qui manque`)
    if (!(await sauver()).warn) problems.push(`${s} : une sauvegarde incomplète n'est pas signalée`)
  }
  await pg.close()
}
await b.close()
if (problems.length) {
  console.log('Contrôle échoué :\n- ' + problems.join('\n- '))
  process.exit(1)
}
console.log(`Contrôle réussi : ${sizes.length} tailles d'écran, captures dans ${out}`)
