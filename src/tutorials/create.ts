/**
 * The "Making things" tutorials: an item, an actor and a journal made from the real Create button. Each makes the same
 * one every time, whatever is typed, and it is deleted at the end. Players see one when Foundry's permissions let them
 * create that kind of document (`needs` in rules/tutorials.ts).
 */
import type { Tutorial, TutorialContext } from '../rules/tutorials'
import { ruleById } from '../effects/rules'
import { CREATE_STEPS } from './create-steps'
import { until } from './kit'
import { isPractice, makePractice, practiceFlags } from './practice'
import { mobData } from './stage'

type Runtime = Partial<Tutorial>
type Plan = { documentName: string; tab: string; name: string; type?: string; data: () => Record<string, any> }
const t = (key: string) => game.i18n.localize(`CRAWLSPACE.Tutorial.Practice.${key}`)

/** Foundry's Create window: a dialog that asks for a name. */
const dialog = () => [...foundry.applications.instances.values()].find((app: any) => app instanceof foundry.applications.api.DialogV2 && app.element?.querySelector('input[name="name"]')) as any

/** The rules the effect chapter shows filled in: more damage for fire spells, and exploding dice for them. */
const exampleRules = () => ['damageBonus', 'explodingDamage'].map((id) => ruleById(id).write({ target: '', value: 'RANK_DIE', scope: 'spells', tags: 'Fire' }))

function making(plan: () => Plan): Runtime {
  const made = (): any => game.collections.get(plan().documentName).find((doc: any) => isPractice(doc) && doc.name === plan().name)
  const createButton = () => document.querySelector<HTMLElement>(`#${plan().tab} [data-action="createEntry"]`)
  /** The effect the Rules tab's button just made, or one made now. */
  const effect = async ({ doc, pressed }: TutorialContext) => {
    if (pressed) await until(() => doc.effects.size, 3000)
    if (!doc.effects.size) await doc.createEmbeddedDocuments('ActiveEffect', [{ name: t('Effect'), type: 'base', img: 'icons/svg/aura.svg' }])
  }
  return {
    start: (context) => {
      // What the Create window makes under the practice name is practice.
      const { documentName, name } = plan()
      const hook = Hooks.on(`preCreate${documentName}`, (doc: any) => {
        if (!doc.parent && !doc.pack && doc.name === name) doc.updateSource({ flags: practiceFlags() })
      })
      context.stopWatching = () => Hooks.off(`preCreate${documentName}`, hook)
    },
    end: async (context) => {
      await dialog()?.close({ animate: false })
      context.stopWatching?.()
    },
    windows: {
      /** The Create window with everything filled in, so what it makes is always the same. */
      dialog: async (context) => {
        if (context.pressed) await until(dialog, 1500)
        if (!dialog()) createButton()?.click()
        const app = await until(dialog, 3000)
        const field = (name: string) => app?.element.querySelector(`[name="${name}"]`) as HTMLInputElement | null
        const { name, type } = plan()
        const kind = field('type')
        if (type && kind && kind.value !== type) {
          kind.value = type
          kind.dispatchEvent(new Event('change', { bubbles: true }))
        }
        if (field('name')) field('name')!.value = name
        return app
      },
      doc: (context) => context.doc?.sheet,
      effect: (context) => context.doc?.effects.contents[0]?.sheet,
    },
    setups: {
      closed: async () => dialog()?.close({ animate: false }),
      made: async (context) => {
        const { documentName, data, name, type } = plan()
        if (context.pressed) await until(made, 5000)
        if (!context.doc || !made()) {
          await dialog()?.close({ animate: false })
          const { items, pages, effects, ...rest } = data()
          context.doc = made()
          if (context.doc) await context.doc.update(rest)
          else context.doc = await makePractice(documentName, { ...rest, name, ...(type ? { type } : {}) })
          for (const [embedded, list] of Object.entries({ Item: items, JournalEntryPage: pages, ActiveEffect: effects })) if (list?.length) await context.doc.createEmbeddedDocuments(embedded, list)
        }
      },
      effect,
      ruled: async (context) => {
        await effect(context)
        const made = context.doc.effects.contents[0]
        if (!made.system.changes?.length) await made.update({ 'system.changes': exampleRules() })
      },
      noEffect: async ({ doc }) => {
        if (doc.effects.size) await doc.deleteEmbeddedDocuments('ActiveEffect', [...doc.effects.keys()])
      },
      /** The page the Add Page button makes, without its window. */
      page: async ({ doc, pressed }: TutorialContext) => {
        if (pressed) await until(() => dialog() || doc.pages.size > 1, 1500)
        await dialog()?.close({ animate: false })
        if (doc.pages.size < 2) await doc.createEmbeddedDocuments('JournalEntryPage', [{ name: t('Page2'), type: 'text', text: { content: `<p>${t('PageText')}</p>` } }])
      },
      onePage: async ({ doc }) => {
        const extra = doc.pages.contents.slice(1).map((page: any) => page.id)
        if (extra.length) await doc.deleteEmbeddedDocuments('JournalEntryPage', extra)
      },
    },
    context: () => ({ row: ({ doc }: TutorialContext) => `#${plan().tab} [data-entry-id="${doc?.id}"]` }),
  }
}

const RUNTIME: Record<string, Runtime> = {
  'create-item': making(() => ({
    documentName: 'Item',
    tab: 'items',
    name: t('Weapon'),
    type: 'weapon',
    data: () => ({ img: 'icons/svg/sword.svg', system: { weaponType: 'melee', damage: { formula: '1d4', types: ['Slashing'] } } }),
  })),
  'create-actor': making(() => ({
    documentName: 'Actor',
    tab: 'actors',
    name: t('Mob'),
    type: 'mob',
    data: () => {
      const { name: _name, type: _type, ...data } = mobData()
      return data
    },
  })),
  'create-journal': making(() => ({
    documentName: 'JournalEntry',
    tab: 'journal',
    name: t('Journal'),
    data: () => ({ pages: [{ name: t('Page1'), type: 'text', text: { content: `<p>${t('PageText')}</p>` } }] }),
  })),
}

export const CREATE_TUTORIALS: Tutorial[] = CREATE_STEPS.map((steps) => ({ ...steps, ...RUNTIME[steps.id] }))
