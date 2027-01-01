/**
 * The character builder's pages (apps/builder.ts): what is on the left-hand list, what each page still needs, and the
 * backgrounds a player makes up while building. Pure: the rules come from the vendored characterBuilder.ts.
 */
import {
  builderBackgroundOptions,
  validateBuilderStep,
  type BuilderCatalogEntry,
  type BuilderDraft,
} from '../crawlspace-shared/shared/characterBuilder'
import { normalizeSkillName } from '../crawlspace-shared/shared/characterSheetRules'
import { builderStages, builderStoryKeys, type BuilderStage } from '../crawlspace-shared/shared/characterBuilderCatalog'

export type CustomBackground = { name: string; skills: string[] }
/** An item added on the gear page: a compendium or world item (`uuid`), or just a name. */
export type ExtraItem = { name: string; quantity: number; uuid?: string }
/** The builder's draft, plus what only this system's builder keeps. */
export type Draft = BuilderDraft & {
  /** The chat message that rolled each stat (roll mode). */
  rollMessages: string[]
  /** Backgrounds being made up, by stage. */
  custom: Partial<Record<BuilderStage, CustomBackground>>
  /** The stages whose background is the made-up one. */
  customOn: BuilderStage[]
  extras: ExtraItem[]
  /** The weapon that uses a combat skill made in this game, found by the player's own builder. */
  weaponUuid?: string
  /** The starting weapon is left out. */
  noWeapon: boolean
  /** Base stats typed in as they are on the sheet: a crawler whose starting stats aren't known. */
  sheetStats?: string[]
  /** Stat points placed after creation, and any other change made to each base stat (a crawler that exists). */
  points?: string[]
  other?: string[]
}

export const PAGES = [
  { id: 'crawler', step: -1 },
  ...builderStages.map((id) => ({ id: id as string, step: 0 })),
  { id: 'combat', step: 1 },
  { id: 'stats', step: 2 },
  { id: 'points', step: 2 },
  ...builderStoryKeys.map((id) => ({ id: id as string, step: 3 })),
  { id: 'gear', step: 4 },
  { id: 'race', step: 5 },
  { id: 'class', step: 5 },
  { id: 'recap', step: 6 },
]
export const isStage = (id: string): id is BuilderStage => (builderStages as readonly string[]).includes(id)

/** The most items the gear page adds. */
export const MAX_EXTRAS = 50
export const baseAttackOf = (draft: { species: string }) => (draft.species === 'human' ? 'Unarmed Combat' : 'Slice Attack')

export type Issue = { key: string; data?: Record<string, string> } | { text: string }

const text = (value: unknown, max = 100) => String(value ?? '').trim().slice(0, max)
/** A made-up background with its name and three skills trimmed. */
export const cleanCustom = (custom?: Partial<CustomBackground> | null): CustomBackground => ({
  name: text(custom?.name),
  skills: [0, 1, 2].map((index) => text(custom?.skills?.[index])),
})

/** What a made-up background still needs: a name nobody has used, and three different skills. */
export function customIssue(draft: Draft, stage: BuilderStage, entries: BuilderCatalogEntry[]): Issue | null {
  const custom = cleanCustom(draft.custom?.[stage])
  if (!custom.name) return { key: 'Issue.CustomName' }
  const name = custom.name.toLowerCase()
  if (entries.some((entry) => entry.content_type === `background_${stage}` && (entry.data.species ?? 'human') === draft.species && entry.name.trim().toLowerCase() === name))
    return { key: 'Issue.CustomTaken', data: { name: custom.name } }
  if (custom.skills.some((skill) => !skill)) return { key: 'Issue.CustomSkills' }
  if (new Set(custom.skills.map(normalizeSkillName)).size < 3) return { key: 'Issue.CustomSame' }
  return null
}

/** The made-up backgrounds in use, as catalog rows, so the builder's own rules treat them like any other. */
export function customRows(draft: Draft): BuilderCatalogEntry[] {
  return builderStages
    .filter((stage) => draft.customOn?.includes(stage))
    .map((stage, index) => {
      const custom = cleanCustom(draft.custom?.[stage])
      return { id: -1 - index, source: 'world', content_type: `background_${stage}`, name: custom.name, data: { species: draft.species, stage, skills: custom.skills, skillLinks: [] } } as unknown as BuilderCatalogEntry
    })
    .filter((row) => row.name)
}

/** What one page still needs, or null. The story, gear and recap never need anything. */
export function pageIssue(draft: Draft, entries: BuilderCatalogEntry[], page: string): Issue | null {
  if (page === 'crawler') {
    if (!draft.name.trim()) return { key: 'Issue.Name' }
    if (!/^\d+$/.test(draft.crawlerNumber) || !Number.isSafeInteger(Number(draft.crawlerNumber)) || Number(draft.crawlerNumber) < 1) return { key: 'Issue.Number' }
    if (draft.species === 'animal' && (!draft.animal.trim() || !['2', '3', '4'].includes(draft.size))) return { key: 'Issue.Animal' }
    return null
  }
  if (isStage(page)) {
    if (draft.customOn.includes(page)) {
      const issue = customIssue(draft, page, entries)
      if (issue) return issue
    }
    const all = [...entries, ...customRows(draft)]
    const chosen = draft.backgrounds[page]
    const option = builderBackgroundOptions(all, draft.species, page).find((item) => item.name === chosen.name)
    if (!option) return { key: 'Issue.Background' }
    const skills = chosen.skills.filter((name) => option.skills.includes(name))
    if (new Set(skills).size !== 2) return { key: 'Issue.TwoSkills' }
    const others = new Set([baseAttackOf(draft), ...builderStages.filter((stage) => stage !== page).flatMap((stage) => draft.backgrounds[stage].skills)].map(normalizeSkillName))
    const twice = skills.find((name) => others.has(normalizeSkillName(name)))
    return twice ? { key: 'Issue.Twice', data: { skill: twice } } : null
  }
  if (page === 'combat' || page === 'stats') {
    const issue = validateBuilderStep(draft, entries, page === 'combat' ? 1 : 2)
    return issue ? { text: issue } : null
  }
  return null
}

/** Give a stat a standard-array number; the stat that had it takes this one's old number, so each is used once. */
export function assignStat(stats: string[], index: number, value: string): string[] {
  const next = [...stats]
  const other = next.findIndex((stat, at) => at !== index && stat === value)
  if (other >= 0) next[other] = next[index]
  next[index] = value
  return next
}

/** The added items as they may be made: names trimmed, whole quantities from 1 to 999, no more than the limit. */
export const cleanExtras = (extras: unknown): ExtraItem[] =>
  (Array.isArray(extras) ? extras : [])
    .slice(0, MAX_EXTRAS)
    .map((entry) => ({
      name: text(entry?.name),
      quantity: Math.min(999, Math.max(1, Math.floor(Number(entry?.quantity) || 1))),
      ...(typeof entry?.uuid === 'string' && entry.uuid ? { uuid: entry.uuid } : {}),
    }))
    .filter((entry) => entry.name)
