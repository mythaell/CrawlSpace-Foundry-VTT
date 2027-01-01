/**
 * "Only against" on Damage Bonus, Attack Bonus and Exploding Damage rules: the kind of enemy an attack has to be aimed
 * at (boss, Elite, non-resident, crawler), its type, race, size and tags. Each one filled in has to match, and within
 * one any of its comma-separated names will do. Pure module.
 */
import { CREATURE_SIZES } from '../config.ts'
import { isBossLike } from './mob-kinds.ts'
import { isCrawler } from './party.ts'
import { sizeClass } from './size.ts'

export type Against = { kind?: string; type?: string; race?: string; size?: string; tags?: string }
export const AGAINST_KINDS = ['', 'boss', 'elite', 'bossOrElite', 'nonResident', 'crawler'] as const
export const AGAINST_TEXTS = ['type', 'race', 'size', 'tags'] as const

const words = (value: unknown, split = /[,;\n]/) => String(value ?? '').split(split).map((word) => word.trim().toLowerCase()).filter(Boolean)
/** A target's own text, which may name several things: "Undead (Zombie)", "Elf / Orc". */
const parts = (value: unknown) => [...new Set([...words(value), ...words(value, /[,;/()\n]/)])]

const sizeNumber = (value: string) => {
  const named = CREATURE_SIZES.find((size) => size.name.toLowerCase() === value)
  return Number(named?.value ?? value)
}

function isKind(actor: any, kind: string) {
  const system = actor?.system ?? {}
  const mob = actor?.type === 'mob'
  const boss = mob && isBossLike(system.kind)
  const elite = !!system.elite
  switch (kind) {
    case 'boss':
      return boss
    case 'elite':
      return elite
    case 'bossOrElite':
      return boss || elite
    case 'nonResident':
      return !!system.outsider
    case 'crawler':
      return isCrawler(actor)
  }
  return true
}

/** Whether one target is the enemy a rule asks for. */
export function foeMatches(against: Against | null | undefined, actor: any): boolean {
  if (!against) return true
  if (!actor) return false
  const system = actor.system ?? {}
  if (against.kind && !isKind(actor, against.kind)) return false
  const any = (wanted: unknown, have: string[]) => {
    const list = words(wanted)
    return !list.length || list.some((word) => have.includes(word))
  }
  const races = [...parts(system.race), ...parts(system.details?.race), ...[...(actor.items ?? [])].filter((item: any) => item.type === 'race').flatMap((item: any) => parts(item.name))]
  if (!any(against.type, parts(system.type))) return false
  if (!any(against.race, races)) return false
  if (!any(against.tags, parts(system.tags))) return false
  const sizes = words(against.size)
  return !sizes.length || sizes.some((size) => sizeNumber(size) === sizeClass(system.details?.size ?? system.size))
}

/** An attack is one roll for all its targets, so the rule counts when it has any and every one of them matches. */
export const foesMatch = (against: Against | null | undefined, targets: readonly any[] = []) => !against || (targets.length > 0 && targets.every((target) => foeMatches(against, target)))

/** What a rule's form filled in, without the blanks; null when it covers any enemy. */
export function againstOf(values: Record<string, unknown>): Against | null {
  if (values.against !== 'some') return null
  const out: Against = {}
  for (const key of ['kind', ...AGAINST_TEXTS] as const) {
    const text = String(values[`foe${key[0].toUpperCase()}${key.slice(1)}`] ?? '').trim()
    if (text) out[key] = text
  }
  return out
}
