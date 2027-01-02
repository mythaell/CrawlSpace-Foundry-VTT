/** The steps of the GM tutorials. What they need is set up in gm.ts. */
import type { Tutorial } from '../rules/tutorials'

export const GM_STEPS: Tutorial[] = [
  {
    id: 'gm-party',
    group: 'gm',
    icon: 'fa-solid fa-people-group',
    key: 'CRAWLSPACE.Tutorial.GmParty',
    chapters: [
      {
        id: 'members',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', setup: 'crawler', target: (context) => context.row(context, 'crawler'), right: true },
          { id: 'Add', setup: 'partyMenu', target: '#context-menu [data-crawl-tutorial="add"]' },
          { id: 'Build', sidebar: 'actors', target: '#actors [data-action="createEntry"]' },
          { id: 'Frames', target: '#crawl-frames', optional: true },
          { id: 'Shown', target: '#crawl-frames select[name="party"]', optional: true },
        ],
      },
      {
        id: 'parties',
        steps: [
          { id: 'Open', target: '#crawl-frames [data-action="parties"]', press: true, optional: true },
          { id: 'Window', window: 'parties' },
          { id: 'Name', window: 'parties', target: 'fieldset' },
          { id: 'Others', window: 'parties', target: 'fieldset:nth-of-type(2)' },
          { id: 'Solo', window: 'parties', target: 'fieldset:nth-of-type(3)' },
          { id: 'Viewers', window: 'parties', target: 'fieldset:nth-of-type(4)' },
        ],
      },
    ],
  },
  {
    id: 'gm-upkeep',
    group: 'gm',
    icon: 'fa-solid fa-hourglass-half',
    key: 'CRAWLSPACE.Tutorial.GmUpkeep',
    chapters: [
      {
        id: 'upkeep',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="upkeep"]', press: true },
          { id: 'Who', window: 'upkeep', target: '.upkeep-roster' },
          { id: 'Rest', window: 'upkeep', target: '.upkeep-action-group' },
          { id: 'Manage', window: 'upkeep', target: '.upkeep-action-group:nth-of-type(2)' },
          { id: 'Loot', window: 'upkeep', target: '.upkeep-action-group:nth-of-type(3)' },
        ],
      },
      {
        id: 'advance',
        steps: [
          { id: 'Mid', window: 'upkeep', target: '[data-kind="session"], .upkeep-action-group:nth-of-type(2) button:nth-of-type(2)' },
          { id: 'Floor', window: 'upkeep', target: '.upkeep-action-group:nth-of-type(2) button:nth-of-type(3)' },
          { id: 'Grind', window: 'upkeep', target: '[data-kind="grinding"]', optional: true },
          { id: 'Asking', window: 'settings', target: 'fieldset:has([name="crawlspace.upkeepAutomation"])' },
        ],
      },
      {
        id: 'time',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="timers"]', press: true },
          { id: 'Skip', window: 'time', target: 'fieldset' },
          { id: 'Clock', window: 'time', target: '[data-action="clock"]' },
          { id: 'Floor', window: 'time', target: '.floor-timer', optional: true },
          { id: 'Add', window: 'time', target: '[data-action="add"]' },
        ],
      },
    ],
  },
  {
    id: 'gm-awards',
    group: 'gm',
    icon: 'fa-solid fa-trophy',
    key: 'CRAWLSPACE.Tutorial.GmAwards',
    chapters: [
      {
        id: 'awards',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Upkeep', setup: 'carl', target: '#scene-controls-tools [data-tool="upkeep"]', press: true },
          { id: 'Open', window: 'upkeep', target: '[data-kind="awards"]' },
          { id: 'Window', window: 'awards' },
          { id: 'Who', window: 'awards', target: '.award-recipients' },
          { id: 'Numbers', window: 'awards', target: '.award-numbers' },
          { id: 'Achievement', window: 'awards', target: '.award-achievement' },
          { id: 'Box', window: 'awards', target: '.award-loot' },
          { id: 'Give', window: 'awards', target: '[data-action="award"]' },
        ],
      },
      {
        id: 'box',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="items"]', press: true },
          { id: 'Create', sidebar: 'items', target: '#items [data-action="createEntry"]' },
          { id: 'Row', sidebar: 'items', setup: 'box', target: (context) => context.row(context, 'box'), press: true },
          { id: 'Sheet', window: 'box', tab: 'details' },
          { id: 'Tier', window: 'box', tab: 'details', target: '.details-grid' },
          { id: 'Fill', window: 'box', tab: 'details', target: '.loot-box-contents' },
          { id: 'Held', window: 'sheet', tab: 'inventory', target: '.loot-box-count' },
        ],
      },
      {
        id: 'manager',
        steps: [
          { id: 'Settings', target: '#sidebar-tabs [data-tab="settings"]', press: true },
          { id: 'Configure', sidebar: 'settings', target: '#settings [data-app="configure"], #settings .settings button', press: true },
          { id: 'Category', window: 'settingsAny', target: 'nav [data-tab="system"]', press: true },
          { id: 'Open', window: 'settings', target: '[data-key="crawlspace.lootTableBuilder"]', press: true },
          { id: 'Window', window: 'loot' },
          { id: 'Systems', window: 'loot', target: '.lbm-systems' },
          { id: 'Quick', window: 'loot', target: '.lbm-nav' },
          { id: 'Tools', window: 'loot', target: '.lbm-tools' },
        ],
      },
    ],
  },
  {
    id: 'gm-looting',
    group: 'gm',
    icon: 'fa-solid fa-box-open',
    key: 'CRAWLSPACE.Tutorial.GmLooting',
    chapters: [
      {
        id: 'bodies',
        steps: [
          { id: 'How', setup: 'body', spot: 'body' },
          { id: 'Items', window: 'body', tab: 'main', target: '.crawl-table:has(.crawl-browse)' },
          { id: 'Gold', window: 'body', tab: 'main', target: '.mob-loot-row' },
          { id: 'First', window: 'settings', target: 'fieldset:has([name="crawlspace.lootFirstPick"])' },
        ],
      },
      {
        id: 'chests',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Make', sidebar: 'actors', target: '#actors [data-action="createEntry"]' },
          { id: 'Row', sidebar: 'actors', setup: 'chest', target: (context) => context.row(context, 'chest'), press: true },
          { id: 'Fill', window: 'chest', target: '.crawl-chest-items' },
          { id: 'Lock', window: 'chest', target: '.crawl-chest-lock' },
          { id: 'Switches', window: 'chest', target: '.crawl-chest-items li' },
        ],
      },
      {
        id: 'shops',
        steps: [
          { id: 'Rule', window: 'homebrew', target: '.form-group:has([name="crawlspace.itemEconomyHouseRule"])' },
          { id: 'Tick', window: 'npc', target: '.pf-actor-fields', optional: true },
          { id: 'Sheet', window: 'shop', tab: 'shop', optional: true },
          { id: 'Head', window: 'shop', tab: 'shop', target: '.crawl-shop-head', optional: true },
          { id: 'Stock', window: 'shop', tab: 'shop', target: '.crawl-shop-list', optional: true },
        ],
      },
    ],
  },
  {
    id: 'gm-mobs',
    group: 'gm',
    icon: 'fa-solid fa-dragon',
    key: 'CRAWLSPACE.Tutorial.GmMobs',
    chapters: [
      {
        id: 'bestiary',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Open', sidebar: 'actors', target: '.crawlspace-bestiary-open', press: true },
          { id: 'Search', window: 'bestiary', target: '.bestiary-toolbar', use: true },
          { id: 'Card', window: 'bestiary', target: '.bestiary-card', optional: true },
        ],
      },
      {
        id: 'fight',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="encounterTuner"]', press: true, optional: true },
          { id: 'Tuner', window: 'tuner', target: '.crawl-encounter-tuner', optional: true },
          { id: 'Pick', window: 'tuner', target: '.form-group:has([name="threat"])', use: true, optional: true },
          { id: 'Result', window: 'tuner', target: '.crawl-encounter-result', optional: true },
          { id: 'Npc', window: 'npc', tab: 'main', target: '.crawl-table' },
        ],
      },
      {
        id: 'crawler',
        steps: [
          { id: 'Tick', window: 'mobCrawler', target: '.pf-kind:has([name="system.crawler"])' },
          { id: 'Side', window: 'mobCrawler', target: '.pf-side' },
          { id: 'Attacks', window: 'mobCrawler', tab: 'main', target: '.crawl-table' },
          { id: 'Skills', window: 'mobCrawler', tab: 'main', target: '.mob-skill-table' },
          { id: 'Hotlist', window: 'mobCrawler', tab: 'main', target: '.mob-skill-title [data-action="openHotlist"]' },
        ],
      },
    ],
  },
  {
    id: 'gm-combat',
    group: 'gm',
    icon: 'fa-solid fa-khanda',
    key: 'CRAWLSPACE.Tutorial.GmCombat',
    chapters: [
      {
        id: 'start',
        steps: [
          { id: 'Room', spot: 'all' },
          { id: 'Create', sidebar: 'combat', target: '#combat .combat-tracker' },
          { id: 'Begin', sidebar: 'combat', target: '#combat .combat-controls', optional: true },
          { id: 'Phases', sidebar: 'combat', setup: 'begun', target: '.phase-strip' },
        ],
      },
      {
        id: 'declare',
        steps: [
          { id: 'Aim', setup: 'aimed', spot: 'all' },
          { id: 'Button', sidebar: 'combat', setup: 'aimed', target: '.declare-selected', press: true },
          { id: 'Targets', window: 'declare', setup: 'aimed', target: '.declare-targets' },
          { id: 'Mobs', window: 'declare', setup: 'aimed', target: '.declare-all-mobs' },
          { id: 'Go', window: 'declare', setup: 'aimed', target: '[data-action="declare"]', press: true },
        ],
      },
      {
        id: 'react',
        steps: [
          { id: 'Card', sidebar: 'chat', setup: 'declared', target: (context) => context.card('') },
          { id: 'Numbers', sidebar: 'chat', setup: 'declared', target: (context) => context.card('.damage-tags') },
          { id: 'Answers', sidebar: 'chat', setup: 'declared', target: (context) => context.card('.declaration .defend-buttons'), optional: true },
          { id: 'Party', sidebar: 'chat', setup: 'declared', target: (context) => context.card('.crawl-party-status'), optional: true },
          { id: 'Tank', sidebar: 'chat', setup: 'declared', target: (context) => context.card('[data-kind="tank"]'), press: true, optional: true },
        ],
      },
      {
        id: 'resolve',
        steps: [
          { id: 'Wait', sidebar: 'chat', setup: 'answered', target: (context) => context.card('') },
          { id: 'Roll', sidebar: 'chat', setup: 'answered', target: (context) => context.card('[data-crawl-action="declaration-damage-all"]'), press: true, optional: true },
          { id: 'Each', sidebar: 'chat', setup: 'rolled', target: (context) => context.card('.declaration-damage-badge'), optional: true },
          { id: 'Apply', sidebar: 'chat', setup: 'rolled', target: (context) => context.card('.card-apply') },
        ],
      },
      {
        id: 'crawlers',
        steps: [
          { id: 'Turn', sidebar: 'combat', setup: 'acting', target: '.phase-waiting' },
          { id: 'Economy', sidebar: 'combat', setup: 'acting', target: '.crawl-economy', optional: true },
          { id: 'CleanUp', sidebar: 'combat', setup: 'acting', target: '.phase-strip' },
          { id: 'End', sidebar: 'combat', setup: 'acting', target: '#combat .combat-controls', optional: true },
        ],
      },
    ],
  },
  {
    id: 'gm-boss',
    group: 'gm',
    icon: 'fa-solid fa-crown',
    key: 'CRAWLSPACE.Tutorial.GmBoss',
    chapters: [
      {
        id: 'make',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Row', sidebar: 'actors', setup: 'boss', target: (context) => context.row(context, 'boss'), press: true },
          { id: 'Kind', window: 'boss', target: '.pf-actor-fields' },
          { id: 'Points', window: 'boss', target: '.pf-stat-strip' },
          { id: 'Actions', window: 'boss', target: '.pf-side' },
          { id: 'Menu', window: 'boss', target: '[data-action="toggleControls"]', press: true },
          { id: 'Face', window: 'boss', setup: 'bossMenu', target: '#context-menu [data-crawl-tutorial="headshot"]' },
        ],
      },
      {
        id: 'entrance',
        steps: [
          { id: 'Auto', sidebar: 'combat', setup: 'bossFight', target: '#combat .combat-tracker' },
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Hand', setup: 'carl', target: '#scene-controls-tools [data-tool="bossBattle"]' },
          { id: 'Bar', setup: 'bossFight', target: '#crawl-boss-bar', optional: true },
          { id: 'Settings', window: 'settings', target: 'fieldset:has([name="crawlspace.autoBossBattle"])' },
        ],
      },
      {
        id: 'after',
        steps: [
          { id: 'Stars', target: '#crawl-frames', optional: true },
          { id: 'Levels', sidebar: 'chat', target: '#chat .chat-log' },
        ],
      },
    ],
  },
  {
    id: 'gm-tools',
    group: 'gm',
    icon: 'fa-solid fa-toolbox',
    key: 'CRAWLSPACE.Tutorial.GmTools',
    chapters: [
      {
        id: 'tools',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="tableTools"]', press: true },
          { id: 'Check', window: 'tools', target: '[data-action="check"]' },
          { id: 'Fall', window: 'tools', target: '[data-action="falling"]' },
          { id: 'Travel', window: 'tools', target: '[data-action="travel"]' },
        ],
      },
      {
        id: 'race',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="race"]', press: true },
          { id: 'Window', window: 'race' },
          { id: 'Mode', window: 'race', target: '.race-top' },
          { id: 'Add', window: 'race', target: '[data-action="addSelected"]' },
          { id: 'Legs', window: 'race', target: '.race-table' },
          { id: 'Post', window: 'race', target: '.race-footer' },
        ],
      },
      {
        id: 'board',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="leaderboard"]', press: true, optional: true },
          { id: 'Window', window: 'board', optional: true },
          { id: 'Rows', window: 'board', target: '.crawl-leaderboard-table', optional: true },
          { id: 'Show', window: 'board', target: 'label:has([name="visible"]), [name="visible"]', optional: true },
          { id: 'Post', window: 'board', target: '.crawl-leaderboard-actions', optional: true },
        ],
      },
    ],
  },
  {
    id: 'gm-items',
    group: 'gm',
    icon: 'fa-solid fa-wand-magic-sparkles',
    key: 'CRAWLSPACE.Tutorial.GmItems',
    chapters: [
      {
        id: 'recipe',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="items"]', press: true },
          { id: 'Row', sidebar: 'items', setup: 'weapon', target: (context) => context.row(context, 'weapon'), press: true },
          { id: 'Crafting', window: 'weapon', target: '.pf-tabs [data-tab="crafting"]', press: true },
          { id: 'Craft', window: 'weapon', tab: 'crafting', target: '.recipe-editor' },
        ],
      },
      {
        id: 'skill',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="items"]', press: true },
          { id: 'Open', sidebar: 'items', target: '[data-crawl-skill-creator]', press: true, optional: true },
          { id: 'Window', window: 'creator', optional: true },
          { id: 'Questions', window: 'creator', target: 'fieldset', optional: true },
          { id: 'Balance', window: 'creator', target: '.crawl-skill-balance', optional: true },
          { id: 'Import', sidebar: 'items', target: '[data-crawl-homebrew-import]' },
        ],
      },
    ],
  },
  {
    id: 'gm-story',
    group: 'gm',
    icon: 'fa-solid fa-map-location-dot',
    key: 'CRAWLSPACE.Tutorial.GmStory',
    chapters: [
      {
        id: 'quests',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="crawlspace"]', press: true },
          { id: 'Open', setup: 'carl', target: '#scene-controls-tools [data-tool="partyScreen"]', press: true },
          { id: 'Tab', window: 'quests', target: '.party-head [data-tab="quests"]', press: true },
          { id: 'Add', window: 'quests', tab: 'quests', target: '.quest-add' },
          { id: 'Status', window: 'quests', tab: 'quests', target: '.quest-list' },
          { id: 'Log', target: '.crawl-messenger-toggle', press: true },
          { id: 'Chat', window: 'messenger', target: '[data-action="newQuest"]' },
          { id: 'Npc', window: 'messenger', target: '.messenger-as' },
        ],
      },
      {
        id: 'places',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="journal"]', press: true },
          { id: 'Open', sidebar: 'journal', target: '.crawl-journal-buttons button', press: true },
          { id: 'Menu', window: 'atlasMenu' },
          { id: 'Builder', window: 'builder', target: '.journal-steps' },
          { id: 'Body', window: 'builder', target: '.journal-tab-body' },
        ],
      },
    ],
  },
  {
    id: 'gm-homebrew',
    group: 'gm',
    icon: 'fa-solid fa-house-chimney',
    key: 'CRAWLSPACE.Tutorial.GmHomebrew',
    chapters: [
      {
        id: 'rules',
        steps: [
          { id: 'Settings', target: '#sidebar-tabs [data-tab="settings"]', press: true },
          { id: 'Configure', sidebar: 'settings', target: '#settings [data-app="configure"], #settings .settings button', press: true },
          { id: 'Category', window: 'settingsAny', target: 'nav [data-tab="system"]', press: true },
          { id: 'Open', window: 'settings', target: '[data-key="crawlspace.homebrewMenu"]', press: true },
          { id: 'Window', window: 'homebrew' },
          { id: 'List', window: 'homebrew', target: '.crawl-homebrew-list' },
          { id: 'Mana', window: 'homebrew', target: '.form-group:has([name="crawlspace.manaRecoveryHouseRule"])' },
          { id: 'Economy', window: 'homebrew', target: '.form-group:has([name="crawlspace.itemEconomyHouseRule"])', optional: true },
        ],
      },
      {
        id: 'space',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Make', sidebar: 'actors', target: '#actors [data-action="createEntry"]' },
          { id: 'Row', sidebar: 'actors', setup: 'space', target: (context) => context.row(context, 'space'), press: true },
          { id: 'Members', window: 'space', target: '.crawl-table:has(.space-members)' },
          { id: 'Upgrades', window: 'space', target: '.crawl-table:nth-of-type(2)' },
          { id: 'Tables', window: 'space', target: '.crawl-table:nth-of-type(3)' },
        ],
      },
      {
        id: 'sets',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="items"]', press: true },
          { id: 'Make', sidebar: 'items', target: '#items [data-action="createEntry"]' },
          { id: 'Row', sidebar: 'items', setup: 'set', target: (context) => context.row(context, 'set'), press: true },
          { id: 'Pieces', window: 'set', tab: 'details', target: '.gear-set-members' },
          { id: 'Bonus', window: 'set', tab: 'rules', target: '.tab.rules' },
        ],
      },
    ],
  },
  {
    id: 'gm-scene',
    group: 'gm',
    icon: 'fa-solid fa-map',
    key: 'CRAWLSPACE.Tutorial.GmScene',
    chapters: [
      {
        id: 'map',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="tokens"]', press: true },
          { id: 'Grid', setup: 'tokens', target: '#scene-controls-tools [data-tool="crawlCalibrate"]' },
          { id: 'Config', window: 'scene', tab: 'grid', target: '.tab.active button' },
          { id: 'Hide', window: 'scene', tab: 'basics', target: '.form-group:has([name="flags.crawlspace.hideMinimap"])' },
          { id: 'Minimap', target: '#crawl-minimap', optional: true },
          { id: 'Hud', setup: 'hud', target: '#token-hud', optional: true },
        ],
      },
      {
        id: 'todo',
        steps: [
          { id: 'Group', target: '#scene-controls [data-control="notes"]', press: true },
          { id: 'Button', setup: 'notes', target: '#scene-controls-tools [data-tool="crawlTodo"]', press: true },
          { id: 'Window', window: 'todo', target: '.crawl-todo-body' },
        ],
      },
      {
        id: 'tidy',
        steps: [
          { id: 'Sort', sidebar: 'actors', target: '#actors [data-action="toggleSort"]' },
          { id: 'Move', sidebar: 'actors', target: '#actors .directory-footer' },
        ],
      },
    ],
  },
  {
    id: 'gm-settings',
    group: 'gm',
    icon: 'fa-solid fa-sliders',
    key: 'CRAWLSPACE.Tutorial.GmSettings',
    chapters: [
      {
        id: 'settings',
        steps: [
          { id: 'Settings', target: '#sidebar-tabs [data-tab="settings"]', press: true },
          { id: 'Configure', sidebar: 'settings', target: '#settings [data-app="configure"], #settings .settings button', press: true },
          { id: 'Category', window: 'settingsAny', target: 'nav [data-tab="system"]', press: true },
          { id: 'Combat', window: 'settings', target: 'fieldset:has([name="crawlspace.autoAdvancePhase"])' },
          { id: 'Upkeep', window: 'settings', target: 'fieldset:has([name="crawlspace.upkeepAutomation"])' },
          { id: 'Craft', window: 'settings', target: 'fieldset:has([name="crawlspace.craftApproval"])' },
          { id: 'Loot', window: 'settings', target: 'fieldset:has([name="crawlspace.lootFirstPick"])' },
        ],
      },
      {
        id: 'players',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Entry', sidebar: 'actors', setup: 'crawler', target: (context) => context.row(context, 'crawler'), right: true },
          { id: 'Own', setup: 'ownMenu', target: '#context-menu [data-crawl-tutorial="own"]' },
          { id: 'Pick', target: '#players' },
          { id: 'Make', window: 'settings', tab: 'core', target: '[data-key="core.permissions"]' },
          { id: 'Teach', sidebar: 'settings', target: '.crawlspace-tutorials' },
        ],
      },
    ],
  },
]
