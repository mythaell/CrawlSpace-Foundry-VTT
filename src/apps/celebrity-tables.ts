/**
 * Random results for the Celebrity window: rolled on the table of that name when the world or a compendium has one
 * (any RollTable whose name holds these words), else picked from this short list.
 */
export type FameTable = 'quirk' | 'greenRoom' | 'cruel' | 'gift' | 'late' | 'humiliation' | 'benefit' | 'quest' | 'favor'

const TABLES: Record<FameTable, { name: string; fallback: string[] }> = {
  quirk: { name: 'interview show quirks', fallback: ['The host only asks questions in rhyme and expects rhymes back.', 'A live vote decides the next question.', 'Every answer has to end with the name of a Sponsor.', 'The whole show is filmed inside a slow-moving lift.', 'A second guest insists they are the crawler’s oldest friend.', 'The set is a replica of somewhere the crawler used to live.'] },
  greenRoom: { name: 'green room complications', fallback: ['The snacks are alive and would like to talk.', 'Another guest wants the crawler’s chair, loudly.', 'A producer hands over a script with the wrong name on it.', 'Wardrobe has “lost” the crawler’s boots.', 'Someone slips the crawler a note asking for help.', 'The door is locked and the show has started.'] },
  cruel: { name: 'cruel behavior', fallback: ['The host plays a clip of the crawler’s worst moment.', 'The host reads out a private message.', 'The host brings out someone the crawler wronged.', 'The host asks who in the party should die first.', 'The host bets against the crawler, live.', 'The host cuts them off at every answer.'] },
  gift: { name: 'crawler rewards', fallback: ['A signed photo of the host, worth something to a collector.', 'A Bronze box from the show.', 'A tip about the floor from the crew.', 'A hot meal and a clean set of clothes.', 'A viewer’s fan art, oddly useful as a map.', 'An invitation to come back.'] },
  late: { name: 'fourth and fifth floor complications', fallback: ['They come back somewhere other than where they left.', 'They come back an hour late.', 'Something followed them back.', 'Their gear arrives ten minutes after they do.', 'A Mob saw them vanish and set an ambush.', 'The transfer shows them a room they were not meant to see.'] },
  humiliation: { name: 'humiliating outcomes', fallback: ['The moment goes viral: −1 Popularity.', 'The patron’s parting insult becomes a catchphrase.', 'The AI finds a sad trombone and keeps it.', 'A consolation box arrives. It holds a joke.'] },
  benefit: { name: 'beneficial outcomes', fallback: ['The patron forgives: failures cost one level of attitude less for the rest of the audition.', 'A box of clothes fit for the stage.', 'Viewers share the moment: +1 Popularity.', 'Advantage with that Skill on the next first impression.', 'A crowd gathers: +1 on Charisma Checks for the rest of the day.', 'An invitation to perform together on a show.'] },
  quest: { name: 'patron quests', fallback: ['Perform where no one wants to hear it, and change their minds.', 'Bring back an instrument a Boss keeps as a trophy.', 'Write a song about the patron’s rival.', 'Escort another of the patron’s acts to a saferoom.', 'Fill a venue that has never been full.', 'Find who has been stealing the patron’s work.'] },
  favor: { name: 'patron favors', fallback: ['Open for a bigger act.', 'Say something kind about the patron on a show.', 'Deliver a sealed letter, unread.', 'Teach the patron’s apprentice for an hour.', 'Wear the patron’s colors for a day.', 'Settle a small debt for them.'] },
}

const plain = (html: string) => {
  const node = document.createElement('div')
  node.innerHTML = String(html ?? '').replace(/<\/(p|li|h\d|td|th|tr|div)>|<br\s*\/?>/gi, ' ')
  return (node.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** A result's text once: many tables repeat the name inside the description, sometimes behind a label. */
const resultText = (result: any) => {
  const name = String(result.name ?? '').trim()
  const text = plain(String(result.description ?? result.text ?? '').replace(/^\s*<strong>[^<]*<\/strong>/i, '').replace(/<br\s*\/?>\s*(?=<strong>)/gi, ' · '))
  return text.includes(name) ? text : [name, text].filter(Boolean).join(' ')
}

async function installedTable(name: string) {
  const matches = (entry: any) => String(entry.name).toLowerCase().includes(name)
  const world = game.tables.find(matches)
  if (world) return world
  for (const pack of game.packs.filter((entry: any) => entry.documentName === 'RollTable')) {
    const found = (await pack.getIndex()).find(matches)
    if (found) return pack.getDocument(found._id)
  }
  return null
}

export async function rollFame(kind: FameTable): Promise<{ total: number; text: string }> {
  const { name, fallback } = TABLES[kind]
  const table: any = await installedTable(name)
  if (table) {
    const { roll, results } = await table.roll()
    const text = (results ?? []).map(resultText).join(' ').trim()
    if (text) return { total: Number(roll?.total) || 0, text }
  }
  const total = (await new Roll(`1d${fallback.length}`).evaluate()).total
  return { total, text: fallback[total - 1] }
}
