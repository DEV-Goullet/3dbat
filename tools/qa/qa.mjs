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
  await click('.layer-switch button[data-layer="archi"]')
  await click('#furnBtn'); await click('#elecBtn'); await shot('04-plan-sans-mob-elec'); await click('#furnBtn'); await click('#elecBtn')
  if (s === 'phone' || s === 'tabp') { await click('#addFab'); await shot('05-ajouter'); await pg.keyboard.press('Escape'); await pg.reload({ waitUntil: 'networkidle0' }); await wait(800) }
  const switchX = () => pg.evaluate(() => Math.round(document.querySelector('.tabs button[data-tab="view3d"]').getBoundingClientRect().x))
  const xPlan = await switchX()
  await click('.tabs button[data-tab="view3d"]'); await wait(2500); await shot('10-3d')
  if (await switchX() !== xPlan) problems.push(`${s} : le sélecteur Plan / 3D change de place entre les deux vues`)
  // vue double sur ordinateur : la sélection et les modifications passent d'un côté à l'autre
  if (s === 'desk') {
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
      if (!t) { problems.push(`vue double : aucun ${name} à toucher sur le plan`); continue }
      await pg.mouse.click(t.x, t.y)
      const hi = await pg.evaluate(() => ({ id: window.__v3d.hiId, n: window.__v3d.hiSaved.size }))
      if (hi.id !== t.id || !hi.n) problems.push(`vue double : le ${name} touché sur le plan ne change pas de couleur en 3D`)
      await shot(`06-double-plan-${name}`)
      await pg.keyboard.press('Escape')
    }
    const at = await pg.evaluate(() => {
      const f = window.__editor().project().furniture.find((x) => x.type === 'sofa'), v = window.__v3d
      const q = v.controls.target.clone().set(f.x, (f.y ?? 0) + f.h / 2, f.z).project(v.camera), r = v.renderer.domElement.getBoundingClientRect()
      return { id: f.id, x: r.x + (q.x + 1) / 2 * r.width, y: r.y + (1 - q.y) / 2 * r.height }
    })
    await pg.mouse.click(at.x, at.y)
    if (await pg.evaluate(() => window.__editor().selected) !== at.id) problems.push('vue double : le canapé touché en 3D n\'est pas sélectionné sur le plan')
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
    }
    if (!open) problems.push(`${s} : la fiche du mur ne s'ouvre pas en touchant un mur`)
    else { await shot('10b-3d-fiche-mur'); await click('#wallSheet .ws-x') }
  }
  await click('#v3dTop'); await shot('10c-3d-dessus'); await pg.evaluate(() => { const v = window.__v3d; v.show(v.project, true) })
  await click('#v3dDims'); await shot('11-3d-cotes'); await click('#v3dDims')
  // murs transparents par défaut : le bouton et la vue doivent être d'accord
  if (!(await pg.evaluate(() => window.__v3d.xray && document.querySelector('#v3dXray').classList.contains('active')))) problems.push(`${s} : les murs ne sont pas transparents à l'ouverture de la 3D`)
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
  await pg.close()
}
await b.close()
if (problems.length) {
  console.log('Contrôle échoué :\n- ' + problems.join('\n- '))
  process.exit(1)
}
console.log(`Contrôle réussi : ${sizes.length} tailles d'écran, captures dans ${out}`)
