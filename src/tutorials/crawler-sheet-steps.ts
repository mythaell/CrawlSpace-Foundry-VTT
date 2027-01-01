/** The steps of the Crawler Sheet tutorial: opening a crawler, the top bar and sidebar, then one chapter for each tab. */
import type { Tutorial, TutorialStep } from '../rules/tutorials'

const on = (tab: string | undefined, steps: Omit<TutorialStep, 'window' | 'tab'>[]): TutorialStep[] => steps.map((step) => ({ ...step, window: 'sheet', ...(tab ? { tab } : {}) }))
/** A tab's chapter: press its icon, then its blocks. */
const tabChapter = (id: string, steps: Omit<TutorialStep, 'window' | 'tab'>[]) => ({
  id,
  steps: [...on(undefined, [{ id: 'Tab', target: `.crawl-tab-icons [data-tab="${id}"]`, press: true }]), ...on(id, steps)],
})

/** Adding from the Compendium Browser: open it from the sheet, press Add on an entry, and see it on the sheet. */
const addChapter = (id: string, kind: 'weapon' | 'skill' | 'spell', sheetTab: string, looks: Omit<TutorialStep, 'window'>[]) => ({
  id,
  steps: [
    ...on(sheetTab, [{ id: 'Open', target: ({ browse }: any) => browse(kind), press: true }]),
    ...looks.map((step) => ({ ...step, window: `${kind}Browser` })),
    { id: 'Add', window: `${kind}Browser`, setup: `${kind}Find`, target: ({ add }: any) => add(kind), press: true, optional: true },
    ...on(sheetTab, [{ id: 'Added', setup: `${kind}Have`, target: ({ row }: any) => row(kind), optional: true }]),
  ],
})

export const CRAWLER_SHEET_STEPS: Tutorial = {
  id: 'crawler-sheet',
  group: 'player',
  icon: 'fa-solid fa-id-card',
  key: 'CRAWLSPACE.Tutorial.CrawlerSheet',
  keepWindows: true,
  chapters: [
    {
      id: 'open',
      steps: [
        { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
        { id: 'Entry', sidebar: 'actors', target: ({ actor }) => `#actors [data-entry-id="${actor.id}"]`, press: true },
        ...on(undefined, [{ id: 'Sheet' }, { id: 'Tabs', target: '.crawl-tab-icons', use: true }]),
      ],
    },
    {
      id: 'top',
      steps: on(undefined, [
        { id: 'Identity', target: '.crawl-identity' },
        { id: 'Level', target: '.level-up-field' },
        { id: 'Health', target: '.progress-track:not(.shield-track)' },
        { id: 'Shield', target: '.shield-track', optional: true },
        { id: 'Mana', target: '.mana-bar-track' },
      ]),
    },
    {
      id: 'sidebar',
      steps: on(undefined, [
        { id: 'Mana', target: '.crawl-sidebar .mana-box' },
        { id: 'Buttons', target: '.crawl-sidebar .buff-button-row' },
        { id: 'Defenses', target: '.crawl-sidebar .defense-row' },
        { id: 'Responses', target: '.crawl-sidebar .sidebar-responses' },
        { id: 'Followers', target: '.crawl-sidebar .sidebar-companions' },
        { id: 'Favor', target: '.crawl-sidebar > label:has([name^="system.details."]), .crawl-sidebar > .crawler-kills-button', span: true },
        { id: 'Movement', target: '.crawl-sidebar > label:has(input[readonly])', span: true },
        { id: 'Upkeep', target: '.crawl-sidebar > .upkeep-button', optional: true },
      ]),
    },
    tabChapter('character', [
      { id: 'Portrait', target: '.tab.character .portrait-box' },
      { id: 'Details', target: '.tab.character .char-fields' },
      { id: 'Stats', target: '.tab.character .char-attributes' },
      { id: 'Builder', target: '.tab.character .char-builder', optional: true },
      { id: 'Background', target: '.tab.character .char-background' },
      { id: 'Social', target: '.tab.character .char-social' },
      { id: 'Overrides', target: '.tab.character .char-calculations > summary' },
    ]),
    tabChapter('actions', [
      { id: 'Hotlist', target: '.tab.actions .hotlist-table' },
      { id: 'HotlistTools', target: '.tab.actions .hotlist-table .head-controls' },
      { id: 'Attacks', target: '.tab.actions .attack-table' },
      { id: 'Attack', target: '.tab.actions .pf-strike .strike-main', optional: true },
      { id: 'Ammo', target: '.tab.actions .ammo-picker', optional: true },
      { id: 'Actions', target: '.tab.actions .action-table', span: true },
    ]),
    tabChapter('inventory', [
      { id: 'Equipment', target: '.tab.inventory .open-doll' },
      { id: 'Crafting', target: '.tab.inventory .open-crafting' },
      { id: 'Gold', target: '.tab.inventory .gold' },
      { id: 'Potions', target: '.tab.inventory .potion-counter', optional: true },
      { id: 'Boxes', target: '.tab.inventory .loot-box-count' },
      { id: 'Filter', target: '.tab.inventory .crawl-filter-bar', use: true },
      { id: 'Add', target: '.tab.inventory .inventory-table .head-controls' },
      { id: 'Item', target: '.tab.inventory .crawl-row .row-main', optional: true },
      { id: 'Controls', target: '.tab.inventory .crawl-row .row-controls', optional: true },
    ]),
    addChapter('addItem', 'weapon', 'inventory', [
      { id: 'Browser' },
      { id: 'Tabs', target: '.browser-tabs' },
      { id: 'Search', target: '.browser-filters', use: true },
      { id: 'Rows', target: '.browser-row' },
    ]),
    tabChapter('skills', [
      { id: 'Filter', target: '.tab.skills .crawl-filter-bar', use: true },
      { id: 'Columns', target: '.tab.skills .table-head' },
      { id: 'Row', target: '.tab.skills .crawl-row .row-main', optional: true },
      { id: 'Expand', target: '.tab.skills .crawl-row:not(.expanded) .row-name', press: true, optional: true },
      { id: 'Read', target: '.tab.skills .crawl-row.expanded .row-details', optional: true },
      { id: 'Mark', target: '.tab.skills .crawl-row .mark', optional: true },
      { id: 'Add', target: '.tab.skills .head-controls' },
    ]),
    addChapter('addSkill', 'skill', 'skills', [
      { id: 'Filters', target: '.browser-filters', use: true },
      { id: 'Rows', target: '.browser-row' },
    ]),
    tabChapter('spells', [
      { id: 'Table', target: '.tab.spells .spell-table' },
      { id: 'Cast', target: '.tab.spells .spell-table .crawl-row .row-main', optional: true },
      { id: 'Inherent', target: '.tab.spells .inherent-table', optional: true },
      { id: 'Learn', target: '.tab.spells .spell-table .head-controls' },
    ]),
    addChapter('addSpell', 'spell', 'spells', [
      { id: 'Filters', target: '.browser-filters', use: true },
    ]),
    tabChapter('abilities', [
      { id: 'Forms', target: '.tab.abilities .crawl-forms', optional: true },
      { id: 'Race', target: '.tab.abilities [data-feature-section="race"]' },
      { id: 'Class', target: '.tab.abilities [data-feature-section="class"]' },
      { id: 'Background', target: '.tab.abilities [data-feature-section="background"]' },
      { id: 'Other', target: '.tab.abilities [data-feature-section="other"]' },
    ]),
    tabChapter('effects', [
      { id: 'Add', target: '.tab.effects .add-debuff' },
      { id: 'Lists', target: '.tab.effects > .list-header, .tab.effects > .item-list', span: true },
      { id: 'Row', target: '.tab.effects .effect-row', optional: true },
    ]),
    tabChapter('biography', [
      { id: 'Achievements', target: '.tab.biography [data-feature-section="achievement"]', optional: true },
      { id: 'Story', target: '.tab.biography > h3, .tab.biography > prose-mirror', span: true },
    ]),
    tabChapter('gameStats', [
      { id: 'Counters', target: '.tab.game-stats .game-stats-counters' },
      { id: 'Rolls', target: '.tab.game-stats .game-stats-rolls' },
      { id: 'End' },
    ]),
  ],
}
