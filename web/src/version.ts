// Une page laissée ouverte (ou installée) garde l'ancienne version : on compare son fichier à celui qui est en ligne.

const bundle = (html: string) => /assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? null

/** Fichier de la version en ligne si elle n'est pas celle de cette page. Null si elle est à jour ou hors connexion. */
export async function newerVersion(): Promise<string | null> {
  const mine = bundle(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '')
  if (!mine) return null
  try {
    const r = await fetch(location.origin + location.pathname, { cache: 'no-store', signal: AbortSignal.timeout(6000) })
    const online = r.ok ? bundle(await r.text()) : null
    return online && online !== mine ? online : null
  } catch { return null }
}
