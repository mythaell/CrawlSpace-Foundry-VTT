/**
 * When a crawler's grinding hours and its one check per skill start again (the grindingReset world setting): at each
 * new day of the game clock, after a Long or Full Rest, or at whichever comes first. Banked hours are always kept.
 */
import { gameDay } from './game-day'
import { currentGrindingState, freshGrinding, grindingUsed, normalizeGrinding, type GrindingReset } from './rules/grinding'

export const grindingReset = (): GrindingReset => {
  const value = game.settings.get('crawlspace', 'grindingReset')
  return value === 'rest' || value === 'both' ? value : 'day'
}

/** The crawler's grinding as it stands now. */
export const grindingNow = (actor: any) => currentGrindingState(normalizeGrinding(actor.getFlag('crawlspace', 'grinding')), gameDay(), grindingReset())

/** A Long or Full Rest: grinding starts again if the setting says so. Whether there was anything to clear. */
export async function restGrinding(actor: any) {
  if (grindingReset() === 'day') return false
  const state = grindingNow(actor)
  if (!grindingUsed(state)) return false
  // '==' replaces the flag: a merge would keep the checks already made.
  await actor.update({ 'flags.crawlspace.==grinding': freshGrinding(state) })
  return true
}

export function registerGrindingReset() {
  game.settings.register('crawlspace', 'grindingReset', {
    name: 'CRAWLSPACE.Grinding.Reset.Name',
    hint: 'CRAWLSPACE.Grinding.Reset.Hint',
    scope: 'world',
    config: true,
    restricted: true,
    type: String,
    choices: { day: 'CRAWLSPACE.Grinding.Reset.Day', rest: 'CRAWLSPACE.Grinding.Reset.Rest', both: 'CRAWLSPACE.Grinding.Reset.Both' },
    default: 'day',
    onChange: () => {
      for (const app of foundry.applications.instances.values()) if ((app as any).document?.type === 'crawler' && (app as any).rendered) (app as any).render(false)
    },
  })
}
