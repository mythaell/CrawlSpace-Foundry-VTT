/**
 * The tutorials that can be played and each user's progress. The system registers its own; a module adds its with
 * game.crawlspace.tutorials.register(tutorial) once the game is ready, using its module id as the group.
 */
import { cleanProgress, type Tutorial, type TutorialProgress } from '../rules/tutorials'

const tutorials = new Map<string, Tutorial>()

export function registerTutorial(tutorial: Tutorial) {
  tutorials.set(tutorial.id, tutorial)
  foundry.applications?.instances?.get('crawl-tutorials')?.render()
}

export const registerAll = (tutorials: Tutorial[]) => tutorials.forEach(registerTutorial)

export const allTutorials = () => [...tutorials.values()]
export const tutorialById = (id: string) => tutorials.get(id)

export function registerTutorialProgress() {
  // Kept with the user's account, so it follows them to another computer.
  game.settings.register('crawlspace', 'tutorialProgress', { scope: 'user', config: false, type: Object, default: {} })
}

export const progressOf = (tutorial: Tutorial): TutorialProgress => cleanProgress(game.settings.get('crawlspace', 'tutorialProgress'), tutorial)

export async function saveProgress(tutorial: Tutorial, change: Partial<TutorialProgress>) {
  const stored = game.settings.get('crawlspace', 'tutorialProgress') ?? {}
  await game.settings.set('crawlspace', 'tutorialProgress', { ...stored, [tutorial.id]: { ...progressOf(tutorial), ...change } })
}
