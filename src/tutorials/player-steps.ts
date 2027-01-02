/** The steps of the player tutorials after the Crawler Sheet's. What they need is set up in player.ts. */
import type { Tutorial } from '../rules/tutorials'

export const PLAYER_STEPS: Tutorial[] = [
  {
    id: 'screen',
    group: 'player',
    icon: 'fa-solid fa-display',
    key: 'CRAWLSPACE.Tutorial.Screen',
    chapters: [
      {
        id: 'screen',
        steps: [
          { id: 'Frames', target: '#crawl-frames', optional: true },
          { id: 'FrameHead', target: '#crawl-frames .crawl-frames-head', optional: true },
          { id: 'Clock', target: '#crawlspace-timers', optional: true },
          { id: 'Minimap', target: '#crawl-minimap', optional: true },
        ],
      },
      {
        id: 'hud',
        steps: [
          { id: 'Hud', setup: 'hud', target: '#crawl-action-hud', optional: true },
          { id: 'Hotlist', setup: 'hud', target: '#crawl-action-hud .crawl-hotbar', optional: true },
          { id: 'Buttons', setup: 'hud', target: '#crawl-action-hud [data-panel="attacks"]', press: true, optional: true },
          { id: 'Attacks', setup: 'hudAttacks', target: '#crawl-action-hud .action-hud-panel', optional: true },
        ],
      },
      {
        id: 'tokens',
        steps: [
          { id: 'Point', setup: 'loose', spot: 'rat', optional: true },
          { id: 'Card', setup: 'card', target: '.crawl-flavor-tip', optional: true },
          { id: 'Badge', setup: 'loose', spot: 'rat', optional: true },
        ],
      },
      {
        id: 'toolbar',
        steps: [
          { id: 'Group', setup: 'loose', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Party', setup: 'carl', target: '#scene-controls-tools [data-tool="partyScreen"]' },
          { id: 'Upkeep', setup: 'carl', target: '#scene-controls-tools [data-tool="upkeep"]' },
          { id: 'Crafting', setup: 'carl', target: '#scene-controls-tools [data-tool="crafting"]' },
          { id: 'ChatLog', target: '.crawl-messenger-toggle', optional: true },
        ],
      },
      {
        id: 'sidebar',
        steps: [
          { id: 'Chat', sidebar: 'chat', target: '#sidebar-tabs [data-tab="chat"]' },
          { id: 'Combat', sidebar: 'combat', target: '#sidebar-tabs [data-tab="combat"]' },
          { id: 'Actors', sidebar: 'actors', target: '#sidebar-tabs [data-tab="actors"]' },
          { id: 'Journal', sidebar: 'journal', target: '#sidebar-tabs [data-tab="journal"]' },
          { id: 'Compendium', sidebar: 'compendium', target: '#sidebar-tabs [data-tab="compendium"]' },
          { id: 'Settings', sidebar: 'settings', target: '#settings .crawlspace-links' },
        ],
      },
    ],
  },
  {
    id: 'builder',
    group: 'player',
    icon: 'fa-solid fa-user-plus',
    key: 'CRAWLSPACE.Tutorial.Builder',
    chapters: [
      {
        id: 'start',
        steps: [
          { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Button', sidebar: 'actors', target: '#actors .crawlspace-builder, #actors [data-action="createEntry"]', optional: true },
          { id: 'Window', window: 'builder', setup: 'crawler' },
          { id: 'Steps', window: 'builder', setup: 'crawler', target: '.builder-nav' },
          { id: 'Name', window: 'builder', setup: 'crawler', target: '.builder-form' },
          { id: 'Stage', window: 'builder', setup: 'childhood', target: '.builder-middle' },
          { id: 'Skills', window: 'builder', setup: 'picked', target: '.builder-detail' },
          { id: 'Custom', window: 'builder', setup: 'childhood', target: '.builder-group:last-child' },
        ],
      },
      {
        id: 'choices',
        steps: [
          { id: 'Combat', window: 'builder', setup: 'combat', target: '.builder-middle' },
          { id: 'Details', window: 'builder', setup: 'fighting', target: '.builder-detail' },
          { id: 'Method', window: 'builder', setup: 'stats', target: '.builder-middle' },
          { id: 'Stats', window: 'builder', setup: 'stats', target: '.builder-stats' },
          { id: 'Story', window: 'builder', setup: 'pastTrauma', target: '.builder-middle' },
          { id: 'Gear', window: 'builder', setup: 'gear', target: '.builder-middle' },
        ],
      },
      {
        id: 'floor3',
        steps: [
          { id: 'Race', window: 'builder', setup: 'race', target: '.builder-middle' },
          { id: 'Details', window: 'builder', setup: 'raceShown', target: '.builder-detail', optional: true },
        ],
      },
      {
        id: 'finish',
        steps: [
          { id: 'Randomize', window: 'builder', setup: 'crawler', target: '[data-action="randomize"]' },
          { id: 'Recap', window: 'builder', setup: 'random', target: '.builder-detail' },
          { id: 'Create', window: 'builder', setup: 'random', target: '[data-action="next"]' },
        ],
      },
    ],
  },
  {
    id: 'combat',
    group: 'player',
    icon: 'fa-solid fa-hand-fist',
    key: 'CRAWLSPACE.Tutorial.Combat',
    chapters: [
      {
        id: 'ready',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="combat"]', press: true },
          { id: 'Tracker', sidebar: 'combat', setup: 'turn', target: '#combat .combat-tracker' },
          { id: 'Phases', sidebar: 'combat', setup: 'turn', target: '#combat .phase-strip' },
          { id: 'Select', setup: 'loose', spot: 'me', press: true },
          { id: 'Target', setup: 'selected', spot: 'rat', key: 'core.target' },
          { id: 'Targeted', setup: 'aimed', spot: 'rat' },
        ],
      },
      {
        id: 'attack',
        steps: [
          { id: 'Open', setup: 'aimed', target: '#crawl-action-hud [data-panel="attacks"]', press: true },
          { id: 'Attack', setup: 'attacks', target: (context) => context.on.sword(context), press: true },
          { id: 'Dialog', window: 'roll', setup: 'rollSword', target: '.roll-check' },
          { id: 'Roll', window: 'roll', setup: 'rollSword', target: 'button[data-action="roll"]', press: true },
          { id: 'Card', setup: 'attacked', target: (context) => context.on.attackCard(context) },
          { id: 'Damage', setup: 'attacked', target: (context) => context.on.damageButton(context), press: true },
          { id: 'Apply', setup: 'damaged', target: (context) => context.on.applyRow(context) },
          { id: 'Hurt', setup: 'hurtMob', target: (context) => context.on.health(context) },
        ],
      },
      {
        id: 'spell',
        steps: [
          { id: 'Slot', setup: 'castReady', target: (context) => context.on.spell(context), press: true },
          { id: 'Roll', window: 'roll', setup: 'rollSpell', target: 'button[data-action="roll"]', press: true },
          { id: 'Card', setup: 'cast', target: (context) => context.on.spellCard(context) },
          { id: 'Mana', window: 'sheet', setup: 'cast', target: '.mana-box' },
          { id: 'Fill', window: 'sheet', tab: 'actions', target: '.hotlist-table' },
        ],
      },
      {
        id: 'move',
        steps: [
          { id: 'Pips', setup: 'moving', target: '#crawl-action-hud .crawl-economy', optional: true },
          { id: 'Move', setup: 'moving', spot: 'around', use: true },
          { id: 'Colors', spot: 'around' },
          { id: 'End', sidebar: 'combat', setup: 'turn', target: '#combat [data-action="nextTurn"]', press: true },
          { id: 'Clean', sidebar: 'combat', target: '#combat .phase-strip' },
        ],
      },
    ],
  },
  {
    id: 'attack-cards',
    group: 'player',
    icon: 'fa-solid fa-shield-halved',
    key: 'CRAWLSPACE.Tutorial.AttackCards',
    chapters: [
      {
        id: 'card',
        steps: [
          { id: 'Window', window: 'mine', setup: 'one' },
          { id: 'Attack', window: 'mine', setup: 'one', target: '.declaration .card-title' },
          { id: 'Numbers', window: 'mine', setup: 'one', target: '.damage-tags' },
          { id: 'Answers', window: 'mine', setup: 'one', target: '.declaration .defend-buttons' },
          { id: 'Chat', sidebar: 'chat', setup: 'log', target: (context) => context.cardInChat(context) },
        ],
      },
      {
        id: 'evade',
        steps: [
          { id: 'Evade', window: 'mine', setup: 'one', target: '[data-kind="evade"]', press: true },
          { id: 'Roll', window: 'roll', setup: 'evading', target: 'button[data-action="roll"]', press: true },
          { id: 'Result', window: 'mine', setup: 'evaded', target: '.declaration-targets .outcome' },
          { id: 'Star', window: 'mine', setup: 'evaded', target: '.favor-reroll', optional: true },
        ],
      },
      {
        id: 'several',
        steps: [
          { id: 'Both', window: 'mine', setup: 'both' },
          { id: 'Single', window: 'mine', setup: 'both', target: '.declaration .defend-buttons' },
          { id: 'Block', window: 'mine', setup: 'both', target: '.declaration [data-kind="block"]', optional: true },
          { id: 'All', window: 'mine', setup: 'both', target: '.declaration-answer-all' },
          { id: 'Tank', window: 'mine', setup: 'both', target: '.declaration-answer-all [data-kind="tank"]', press: true },
          { id: 'Tanked', window: 'mine', setup: 'tanked', target: '.declaration-targets .outcome', span: true },
        ],
      },
      {
        id: 'friend',
        steps: [
          { id: 'Lines', window: 'mine', setup: 'party', target: '.crawl-party-status', optional: true },
          { id: 'Name', window: 'mine', setup: 'party', target: '.crawl-party-status [data-party-card]', press: true, optional: true },
          { id: 'Theirs', window: 'friend', setup: 'party' },
          { id: 'Taunt', window: 'friend', setup: 'party', target: '[data-crawl-action="taunt-hit"]' },
          { id: 'Catch', window: 'friend', setup: 'party', target: '[data-crawl-action="catch-hit"]', press: true },
          { id: 'Caught', window: 'friend', setup: 'caught', target: '.declaration-targets li' },
        ],
      },
      {
        id: 'save',
        steps: [
          { id: 'Line', window: 'mine', setup: 'near', target: '.crawl-party-status .party-near [data-party-card]', press: true, optional: true },
          { id: 'Missed', window: 'friend', setup: 'near', target: '.declaration-targets .outcome' },
          { id: 'Intervene', window: 'friend', setup: 'near', target: '[data-crawl-action="intervene-defense"]', press: true },
          { id: 'Saved', window: 'friend', setup: 'saved', target: '.declaration-targets li' },
        ],
      },
      {
        id: 'damage',
        steps: [
          { id: 'Rolled', window: 'mine', setup: 'rolled', target: '.declaration-damage-badge', optional: true },
          { id: 'Late', window: 'mine', setup: 'rolled', target: '.declaration-targets' },
        ],
      },
    ],
  },
  {
    id: 'defend',
    group: 'player',
    icon: 'fa-solid fa-heart-pulse',
    key: 'CRAWLSPACE.Tutorial.Defend',
    chapters: [
      {
        id: 'heal',
        steps: [
          { id: 'Health', window: 'sheet', setup: 'hurt', target: '.progress-track:not(.shield-track)' },
          { id: 'Drink', setup: 'thirsty', target: (context) => context.on.potion(context), press: true },
          { id: 'Apply', setup: 'drunk', target: (context) => context.on.healButton(context), press: true },
          { id: 'Healed', window: 'sheet', setup: 'healed', target: '.progress-track:not(.shield-track)' },
        ],
      },
      {
        id: 'trouble',
        steps: [
          { id: 'Tab', window: 'sheet', setup: 'burned', target: '.crawl-tab-icons [data-tab="effects"]', press: true },
          { id: 'Burned', window: 'sheet', tab: 'effects', setup: 'burned', target: '.tab.effects .crawl-row, .tab.effects [data-effect-id]' },
          { id: 'Dying', window: 'sheet', setup: 'dying', target: '.progress-track:not(.shield-track)' },
        ],
      },
    ],
  },
  {
    id: 'followers',
    group: 'player',
    icon: 'fa-solid fa-paw',
    key: 'CRAWLSPACE.Tutorial.Followers',
    chapters: [
      {
        id: 'link',
        steps: [
          { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', target: ({ entry, ...context }) => entry(context), press: true },
          { id: 'Section', window: 'sheet', target: '.sidebar-companions' },
          { id: 'Make', window: 'sheet', target: ({ make }) => make(), press: true, optional: true },
          { id: 'Made', window: 'made', optional: true },
          { id: 'Link', sidebar: 'actors', window: 'sheet', setup: 'stray', target: ({ drop }) => drop(true), from: (context) => context.stray(context), optional: true },
          { id: 'GmLinks', window: 'sheet', setup: 'stray', target: ({ drop }) => drop(false), optional: true },
          { id: 'Linked', window: 'sheet', setup: 'linked', target: (context) => context.row(context) },
          { id: 'Open', window: 'sheet', setup: 'linked', target: (context) => context.row(context, '[data-action="openCompanion"]'), press: true },
        ],
      },
      {
        id: 'sheet',
        steps: [
          { id: 'Owner', window: 'pet', setup: 'linked', target: '.companion-banner' },
          { id: 'Kind', window: 'pet', target: '.pf-actor-fields' },
          { id: 'Health', window: 'pet', target: '.mob-slots' },
          { id: 'Skills', window: 'pet', tab: 'main', target: '.follower-skills' },
          { id: 'Role', window: 'pet', tab: 'main', target: '.crawl-table:has(.follower-evade)', optional: true },
        ],
      },
      {
        id: 'care',
        steps: [
          { id: 'Attitude', window: 'pet', setup: 'linked', target: '.pet-attitude', optional: true },
          { id: 'Tame', window: 'pet', target: '[data-action="tameFollower"]', optional: true },
          { id: 'Guide', window: 'pet', target: '[data-action="commandFollower"]', optional: true },
          { id: 'Levels', window: 'pet', target: '.pf-level-badge' },
        ],
      },
      {
        id: 'riding',
        steps: [
          { id: 'Select', spot: 'me', press: true },
          { id: 'Mount', setup: 'onFoot', spot: 'mount', key: 'crawlspace.toggleMount' },
          { id: 'Riding', setup: 'mounted', spot: 'both' },
        ],
      },
      {
        id: 'unlink',
        steps: [
          { id: 'Unlink', window: 'sheet', setup: 'linked', target: (context) => context.row(context, '[data-action="unlinkCompanion"]'), press: true },
          { id: 'Gone', window: 'sheet', setup: 'unlinked', target: '.sidebar-companions' },
        ],
      },
    ],
  },
  {
    id: 'party-screen',
    group: 'player',
    icon: 'fa-solid fa-users-viewfinder',
    key: 'CRAWLSPACE.Tutorial.PartyScreen',
    chapters: [
      {
        id: 'overview',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="partyScreen"]', press: true },
          { id: 'Window', window: 'party', tab: 'overview' },
          { id: 'Member', window: 'closed', tab: 'overview', target: '.party-member', optional: true },
          { id: 'Leader', window: 'party', tab: 'overview', target: '.party-member.leader .member-name', optional: true },
          { id: 'Name', window: 'party', target: '.party-head' },
          { id: 'Skills', window: 'party', tab: 'overview', target: '.party-skills', optional: true },
        ],
      },
      {
        id: 'member',
        steps: [
          { id: 'Press', window: 'closed', tab: 'overview', target: '.party-member .member-name [data-action="toggleMember"]', press: true, optional: true },
          { id: 'Details', window: 'opened', tab: 'overview', target: '.party-member.expanded .member-details', optional: true },
          { id: 'Facts', window: 'opened', tab: 'overview', target: '.party-member.expanded .member-facts', optional: true },
          { id: 'Traits', window: 'opened', tab: 'overview', target: '.party-member.expanded .member-traits', optional: true },
          { id: 'Doll', window: 'opened', tab: 'overview', target: '.party-member.expanded .member-doll', optional: true },
          { id: 'Lists', window: 'opened', tab: 'overview', target: '.party-member.expanded .member-lists', optional: true },
        ],
      },
      {
        id: 'quests',
        steps: [
          { id: 'Tab', window: 'party', target: '.party-head [data-tab="quests"]', press: true },
          { id: 'List', window: 'party', tab: 'quests', target: '.quest-list' },
          { id: 'Detail', window: 'party', tab: 'quests', target: '.quest-detail' },
        ],
      },
    ],
  },
  {
    id: 'crafting',
    group: 'player',
    icon: 'fa-solid fa-hammer',
    key: 'CRAWLSPACE.Tutorial.CraftingTour',
    chapters: [
      {
        id: 'recipes',
        steps: [
          { id: 'Group', setup: 'selected', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="crafting"]', press: true },
          { id: 'Window', window: 'crafting', setup: 'list' },
          { id: 'Tables', window: 'crafting', setup: 'list', target: '.craft-rail-box' },
          { id: 'Category', window: 'crafting', setup: 'list', target: '.craft-categories [data-category="alchemy"]', press: true },
          { id: 'Known', window: 'crafting', setup: 'known', target: '[data-action="filter"][data-filter="known"]', press: true },
          { id: 'Recipe', window: 'crafting', setup: 'known', target: (context) => context.recipeRow(context), press: true },
        ],
      },
      {
        id: 'making',
        steps: [
          { id: 'Output', window: 'crafting', setup: 'picked', target: '.craft-output, .craft-stats', span: true },
          { id: 'Needs', window: 'crafting', setup: 'picked', target: '.craft-needs' },
          { id: 'Ingredients', window: 'crafting', setup: 'picked', target: '.craft-ingredients' },
          { id: 'Craft', window: 'crafting', setup: 'picked', target: '[data-action="craft"]', press: true },
          { id: 'Roll', window: 'roll', target: 'button[data-action="roll"]', press: true },
          { id: 'Result', setup: 'crafted', target: ({ card }) => card() },
          { id: 'Have', window: 'sheet', tab: 'inventory', setup: 'have', target: (context) => context.salve(context) },
        ],
      },
      {
        id: 'experiment',
        steps: [
          { id: 'Tab', window: 'crafting', setup: 'list', target: '.craft-tabs [data-tab="experiment"]', press: true },
          { id: 'Bench', window: 'crafting', setup: 'bench', target: '[data-bench-drop]', from: (context) => context.herb(context), beside: 'bag' },
          { id: 'Quantity', window: 'crafting', setup: 'wish', target: '[data-bench-drop]' },
          { id: 'Wish', window: 'crafting', setup: 'wish', target: '.craft-desired' },
        ],
      },
      {
        id: 'sending',
        steps: [
          { id: 'Where', window: 'crafting', setup: 'wish', target: '.craft-bench-table' },
          { id: 'Note', window: 'crafting', setup: 'wish', target: 'label:has(> [data-bench-note])' },
          { id: 'Send', window: 'crafting', setup: 'wish', target: '[data-action="submitExperiment"]' },
          { id: 'Answer', setup: 'answer', target: ({ answerCard, ...context }) => answerCard(context) },
        ],
      },
    ],
  },
  {
    id: 'chat-log',
    group: 'player',
    icon: 'fa-solid fa-comments',
    key: 'CRAWLSPACE.Tutorial.ChatLog',
    chapters: [
      {
        id: 'add',
        steps: [
          { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', target: ({ entry, ...context }) => entry(context), press: true },
          { id: 'Tab', window: 'sheet', target: '.crawl-tab-icons [data-tab="actions"]', press: true },
          { id: 'Browse', window: 'sheet', tab: 'actions', target: ({ browse }) => browse, press: true },
          { id: 'Add', window: 'browser', setup: 'find', target: ({ add }) => add, press: true },
          { id: 'Added', window: 'sheet', tab: 'actions', setup: 'have', target: (context) => context.row(context) },
        ],
      },
      {
        id: 'bump',
        steps: [
          { id: 'Select', setup: 'loose', spot: 'me', press: true },
          { id: 'Target', setup: 'selected', spot: 'npc', key: 'core.target' },
          { id: 'Use', window: 'sheet', tab: 'actions', setup: 'aimed', target: (context) => context.fists(context), press: true },
          { id: 'Card', setup: 'bumped', target: ({ card }) => card() },
        ],
      },
      {
        id: 'chats',
        steps: [
          { id: 'Open', setup: 'bumped', target: '.crawl-messenger-toggle', press: true },
          { id: 'Window', window: 'messenger' },
          { id: 'As', window: 'messenger', target: '.messenger-as' },
          { id: 'New', window: 'messenger', target: '.messenger-new', press: true },
          { id: 'Pick', window: 'pick', target: '.messenger-pick-list' },
          { id: 'Write', window: 'chat', setup: 'closePick', target: '.messenger-chat footer' },
          { id: 'Threads', window: 'chat', target: '.messenger-threads ol' },
        ],
      },
    ],
  },
  {
    id: 'gear',
    group: 'player',
    icon: 'fa-solid fa-sack-dollar',
    key: 'CRAWLSPACE.Tutorial.Gear',
    chapters: [
      {
        id: 'wear',
        steps: [
          { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', target: ({ entry, ...context }) => entry(context), press: true },
          { id: 'Tab', window: 'sheet', target: '.crawl-tab-icons [data-tab="inventory"]', press: true },
          { id: 'Open', window: 'sheet', tab: 'inventory', target: '.open-doll', press: true },
          { id: 'Doll', window: 'doll', target: '.doll-stage' },
          { id: 'Rings', window: 'doll', target: '.doll-accessories', optional: true },
        ],
      },
      {
        id: 'loot',
        steps: [
          { id: 'Body', setup: 'body', spot: 'body', press: true },
          { id: 'Window', window: 'loot', setup: 'body' },
          { id: 'Take', window: 'loot', setup: 'body', target: '[data-action="takeAll"]', press: true },
          { id: 'Took', window: 'sheet', tab: 'inventory', setup: 'took', target: (context) => context.loot(context) },
          { id: 'Give', window: 'sheet', tab: 'inventory', target: (context) => context.potion(context) },
          { id: 'Boxes', window: 'sheet', tab: 'inventory', target: '.loot-box-count' },
        ],
      },
      {
        id: 'rest',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="upkeep"]', press: true },
          { id: 'Who', window: 'upkeep', target: '.upkeep-roster' },
          { id: 'Rest', window: 'upkeep', target: '.upkeep-action-group:has([data-kind="short"]), .upkeep-action-group' },
          { id: 'Grow', window: 'upkeep', target: '.upkeep-action-group:nth-of-type(2)' },
          { id: 'Ask', window: 'upkeep' },
        ],
      },
    ],
  },
  {
    id: 'looks',
    group: 'player',
    icon: 'fa-solid fa-circle-user',
    key: 'CRAWLSPACE.Tutorial.Looks',
    chapters: [
      {
        id: 'token',
        steps: [
          { id: 'Actors', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', target: ({ entry, ...context }) => entry(context), press: true },
          { id: 'Menu', window: 'sheet', target: '[data-action="toggleControls"]', press: true },
          { id: 'Make', window: 'sheet', setup: 'menu', target: '#context-menu [data-crawl-tutorial="token"]', press: true },
          { id: 'Window', window: 'token' },
          { id: 'Image', window: 'token', target: '[data-action="chooseImage"]' },
          { id: 'Preview', window: 'token', target: '.token-maker-stage', use: true, optional: true },
          { id: 'Zoom', window: 'token', target: 'label:has(> [data-field="zoom"])', use: true, optional: true },
        ],
      },
      {
        id: 'finish',
        steps: [
          { id: 'Look', window: 'token', target: '.token-maker-controls > .token-maker-row:not(.token-maker-buttons)', span: true, use: true, optional: true },
          { id: 'Pop', window: 'token', target: '.token-maker-pop', use: true, optional: true },
          { id: 'Use', window: 'token', target: '.token-maker-buttons.end', optional: true },
        ],
      },
      {
        id: 'headshot',
        steps: [
          { id: 'Menu', window: 'sheet', target: '[data-action="toggleControls"]', press: true },
          { id: 'Make', window: 'sheet', setup: 'menu', target: '#context-menu [data-crawl-tutorial="headshot"]', press: true },
          { id: 'Window', window: 'headshot' },
          { id: 'Crop', window: 'headshot', target: '.headshot-preview, [data-action="chooseImage"]', use: true },
          { id: 'Zoom', window: 'headshot', target: '.headshot-zoom', use: true, optional: true },
          { id: 'Save', window: 'headshot', target: '.headshot-buttons.end', optional: true },
        ],
      },
    ],
  },
  {
    id: 'colors',
    group: 'player',
    icon: 'fa-solid fa-palette',
    key: 'CRAWLSPACE.Tutorial.Colors',
    chapters: [
      {
        id: 'open',
        steps: [
          { id: 'Settings', target: '#sidebar-tabs [data-tab="settings"]', press: true },
          { id: 'Configure', sidebar: 'settings', target: '#settings [data-app="configure"], #settings .settings button', press: true },
          { id: 'Category', window: 'settingsAny', target: 'nav [data-tab="system"]', press: true },
          { id: 'Mine', window: 'settings', target: '.form-group:has([name="crawlspace.theme"])' },
          { id: 'Open', window: 'settings', target: '[data-key="crawlspace.themeMenu"]', press: true },
        ],
      },
      {
        id: 'pick',
        steps: [
          { id: 'List', window: 'theme', setup: 'preset', target: '.theme-list ul:nth-of-type(2)', use: true },
          { id: 'Sample', window: 'theme', target: '.crawl-theme-sample' },
          { id: 'Try', window: 'theme', target: '.theme-try', use: true },
          { id: 'Use', window: 'theme', target: '[data-action="use"]' },
          { id: 'Everyone', window: 'theme', setup: 'preset', target: '[data-action="useForAll"]', optional: true },
          { id: 'Match', window: 'theme', target: '.theme-match', optional: true },
        ],
      },
      {
        id: 'make',
        steps: [
          { id: 'Copy', window: 'theme', setup: 'preset', target: '[data-action="copy"]', press: true },
          { id: 'Color', window: 'theme', setup: 'made', target: '.theme-color[data-color="primary"]', use: true },
          { id: 'Warning', window: 'theme', setup: 'faint', target: '.theme-color[data-color="muted"]', use: true },
          { id: 'Advanced', window: 'theme', setup: 'made', target: '.theme-colors details', use: true },
          { id: 'Undo', window: 'theme', setup: 'made', target: '.theme-head [data-action="resetTheme"]' },
          { id: 'Save', window: 'theme', setup: 'made', target: 'footer [data-action="save"]' },
          { id: 'Share', window: 'theme', setup: 'made', target: '.theme-head [data-action="exportFile"]' },
        ],
      },
    ],
  },
  {
    id: 'compendium',
    group: 'player',
    icon: 'fa-solid fa-book-open-reader',
    key: 'CRAWLSPACE.Tutorial.CompendiumTour',
    chapters: [
      {
        id: 'find',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="compendium"]', press: true },
          { id: 'Open', sidebar: 'compendium', target: '.crawl-browser-open', press: true },
          { id: 'Tabs', window: 'browser', target: '.browser-tabs', use: true },
          { id: 'Search', window: 'browser', target: '.browser-filters .browser-block', use: true },
          { id: 'Filters', window: 'browser', target: '.browser-group', use: true, optional: true },
          { id: 'Sources', window: 'browser', target: '[data-fold="packs"]', optional: true },
        ],
      },
      {
        id: 'use',
        steps: [
          { id: 'Row', window: 'browser', target: '.browser-row' },
          { id: 'Drag', window: 'browser', target: '.browser-list' },
          { id: 'Add', window: 'browser' },
        ],
      },
    ],
  },
]
