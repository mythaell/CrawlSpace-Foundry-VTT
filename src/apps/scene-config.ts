/**
 * Scene configuration tweaks. The grid row leaves Basics (it is on the Grid tab) without Foundry's tool button. Foundry V14 shows the initial view position (x, y, zoom and the "capture" button) on the
 * Levels tab; CrawlSpace moves it to the Basics tab, where GMs look for it. The fields keep their names, so the form
 * still saves them, and the capture button keeps its action. Basics also gets "Hide the minimap": no minimap on the
 * scene for anyone, the GM included (canvas/minimap.ts, and the CrawlSpace Atlas module's own minimap).
 */
function addMinimapSetting(scene: any, html: HTMLElement) {
  const basics = html.querySelector('.tab[data-tab="basics"]')
  const name = 'flags.crawlspace.hideMinimap'
  if (!basics || basics.querySelector(`[name="${name}"]`)) return
  const field = new foundry.data.fields.BooleanField()
  const group = field.toFormGroup(
    { label: game.i18n.localize('CRAWLSPACE.Minimap.HideOnScene'), hint: game.i18n.localize('CRAWLSPACE.Minimap.HideOnSceneHint') },
    { name, value: !!scene?.getFlag?.('crawlspace', 'hideMinimap') },
  )
  const fieldset = basics.querySelector(':scope > fieldset:last-of-type')
  if (fieldset) fieldset.after(group)
  else basics.append(group)
}

export function registerSceneConfigTweaks() {
  Hooks.on('renderSceneConfig', (app: any, html: HTMLElement) => {
    addMinimapSetting(app.document, html)
    // The grid size and type live on the Grid tab; Basics only mirrors them. CrawlSpace's "Calibrate grid from the
    // map" (apps/grid-calibration.ts) replaces Foundry's Grid Configuration tool.
    html.querySelector('.tab[data-tab="basics"] [data-name="grid.size"]')?.closest('.form-group')?.remove()
    for (const button of html.querySelectorAll('[data-action="openGridConfig"]')) button.remove()
    const group = html.querySelector('[name="initial.x"]')?.closest('.form-group')
    const basics = html.querySelector('.tab[data-tab="basics"]')
    if (!group || !basics || basics.contains(group)) return
    const anchor = basics.querySelector(':scope > fieldset:last-of-type')
    if (anchor) anchor.after(group)
    else basics.append(group)
  })
}
