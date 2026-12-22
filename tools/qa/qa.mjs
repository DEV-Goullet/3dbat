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
