/** The steps of the "Making things" tutorials. What they make is set up in create.ts. */
import type { Tutorial } from '../rules/tutorials'

export const CREATE_STEPS: Tutorial[] = [
  {
    id: 'create-item',
    group: 'create',
    needs: 'ITEM_CREATE',
    icon: 'fa-solid fa-shield',
    key: 'CRAWLSPACE.Tutorial.CreateItem',
    chapters: [
      {
        id: 'create',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="items"]', press: true },
          { id: 'Create', sidebar: 'items', setup: 'closed', target: '#items [data-action="createEntry"]', press: true },
          { id: 'Name', window: 'dialog', target: '.form-group:has([name="name"])' },
          { id: 'Type', window: 'dialog', target: '.form-group:has([name="type"])' },
          { id: 'Go', window: 'dialog', target: 'button[data-action="ok"]', press: true },
          { id: 'Sheet', window: 'doc', setup: 'made' },
        ],
      },
      {
        id: 'details',
        steps: [
          { id: 'Text', window: 'doc', tab: 'description', setup: 'made', target: '.tab.description' },
          { id: 'Tab', window: 'doc', setup: 'made', target: '.pf-tabs [data-tab="details"]', press: true },
          { id: 'Kind', window: 'doc', tab: 'details', setup: 'made', target: '.details-grid' },
          { id: 'Damage', window: 'doc', tab: 'details', setup: 'made', target: 'fieldset.damage' },
          { id: 'Side', window: 'doc', setup: 'made', target: '.pf-summary' },
        ],
      },
      {
        id: 'effect',
        steps: [
          { id: 'Tab', window: 'doc', setup: 'made', target: '.pf-tabs [data-tab="rules"]', press: true },
          { id: 'Add', window: 'doc', tab: 'rules', setup: 'noEffect', target: '[data-action="createEffect"]', press: true },
          { id: 'Header', window: 'doc', tab: 'rules', setup: 'effect', target: '.effect-block-header' },
          { id: 'Rule', window: 'doc', tab: 'rules', setup: 'effect', target: '.rules-list' },
          { id: 'Example', window: 'doc', tab: 'rules', setup: 'ruled', target: '[data-rule-type="damageBonus"]' },
          { id: 'Tags', window: 'doc', tab: 'rules', setup: 'ruled', target: '[data-rule-type="damageBonus"] label:has([data-rule-field="tags"])' },
          { id: 'RankOf', window: 'doc', tab: 'rules', setup: 'ruled', target: '[data-rule-type="damageBonus"] label:has([data-rule-field="rankOf"])' },
          { id: 'Explode', window: 'doc', tab: 'rules', setup: 'ruled', target: '[data-rule-type="explodingDamage"]' },
          { id: 'Open', window: 'doc', tab: 'rules', setup: 'ruled', target: '.effect-block-header .effect-name', press: true },
          { id: 'Window', window: 'effect', setup: 'ruled' },
          { id: 'Kind', window: 'effect', setup: 'ruled', target: '.pf-summary' },
        ],
      },
      {
        id: 'use',
        steps: [
          { id: 'Row', sidebar: 'items', setup: 'made', target: ({ row, ...context }) => row(context) },
          { id: 'Give', sidebar: 'items', setup: 'made', target: ({ row, ...context }) => row(context) },
        ],
      },
    ],
  },
  {
    id: 'create-actor',
    group: 'create',
    needs: 'ACTOR_CREATE',
    icon: 'fa-solid fa-user-plus',
    key: 'CRAWLSPACE.Tutorial.CreateActor',
    chapters: [
      {
        id: 'create',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="actors"]', press: true },
          { id: 'Create', sidebar: 'actors', setup: 'closed', target: '#actors [data-action="createEntry"]', press: true },
          { id: 'Name', window: 'dialog', target: '.form-group:has([name="name"])' },
          { id: 'Type', window: 'dialog', target: '.form-group:has([name="type"])' },
          { id: 'Go', window: 'dialog', target: 'button[data-action="ok"]', press: true },
          { id: 'Sheet', window: 'doc', setup: 'made' },
        ],
      },
      {
        id: 'sheet',
        steps: [
          { id: 'Kind', window: 'doc', setup: 'made', target: '.pf-actor-fields' },
          { id: 'Crawler', window: 'doc', setup: 'made', target: '[name="system.crawler"]' },
          { id: 'Level', window: 'doc', setup: 'made', target: '.pf-stat-strip' },
          { id: 'Side', window: 'doc', setup: 'made', target: '.pf-side' },
          { id: 'Attacks', window: 'doc', tab: 'main', setup: 'made', target: '.crawl-table' },
          { id: 'Notes', window: 'doc', tab: 'notes', setup: 'made', target: '.flavor-field' },
        ],
      },
      {
        id: 'use',
        steps: [
          { id: 'Map', sidebar: 'actors', setup: 'made', target: ({ row, ...context }) => row(context) },
          { id: 'Own', sidebar: 'actors', setup: 'made', target: ({ row, ...context }) => row(context) },
        ],
      },
      {
        id: 'import',
        steps: [
          { id: 'Button', sidebar: 'actors', target: '.crawlspace-import' },
          { id: 'Which', sidebar: 'actors', target: '.crawlspace-import' },
        ],
      },
    ],
  },
  {
    id: 'create-journal',
    group: 'create',
    needs: 'JOURNAL_CREATE',
    icon: 'fa-solid fa-book',
    key: 'CRAWLSPACE.Tutorial.CreateJournal',
    chapters: [
      {
        id: 'create',
        steps: [
          { id: 'Tab', target: '#sidebar-tabs [data-tab="journal"]', press: true },
          { id: 'Create', sidebar: 'journal', setup: 'closed', target: '#journal [data-action="createEntry"]', press: true },
          { id: 'Name', window: 'dialog', target: '.form-group:has([name="name"])' },
          { id: 'Go', window: 'dialog', target: 'button[data-action="ok"]', press: true },
          { id: 'Sheet', window: 'doc', setup: 'made' },
        ],
      },
      {
        id: 'pages',
        steps: [
          { id: 'Edit', window: 'doc', setup: 'made', target: '.journal-entry-page' },
          { id: 'Add', window: 'doc', setup: 'onePage', target: '[data-action="createPage"]', press: true },
          { id: 'Added', window: 'doc', setup: 'page', target: '.toc' },
        ],
      },
      {
        id: 'share',
        steps: [
          { id: 'Private', sidebar: 'journal', setup: 'made', target: ({ row, ...context }) => row(context) },
          { id: 'Share', sidebar: 'journal', setup: 'made', target: ({ row, ...context }) => row(context) },
        ],
      },
    ],
  },
]
