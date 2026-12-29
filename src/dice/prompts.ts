/** The window that asks for a formula's prompts (`?{Label|default}`), all of them at once. */
import { answerPrompts, promptsIn, type DicePrompt } from '../rules/dice-formula'

const t = (key: string) => game.i18n.localize(`CRAWLSPACE.Dice.${key}`)

async function promptWindow(prompts: DicePrompt[], hint: string): Promise<Record<string, string> | null> {
  const esc = foundry.utils.escapeHTML
  const rows = prompts.map((prompt, index) => {
    const field = prompt.options.length
      ? `<select name="p${index}">${prompt.options.map((option) => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select>`
      : `<input type="text" name="p${index}" value="${esc(prompt.value)}"${index ? '' : ' autofocus'}>`
    return `<div class="form-group"><label>${esc(prompt.label || t('PromptValue'))}</label><div class="form-fields">${field}</div></div>`
  })
  return foundry.applications.api.DialogV2.wait({
    window: { title: t('PromptTitle'), icon: 'fa-solid fa-dice-d20' },
    position: { width: 380 },
    content: `${rows.join('')}<p class="hint">${esc(hint)}</p>`,
    rejectClose: false,
    buttons: [
      {
        action: 'roll',
        label: game.i18n.localize('CRAWLSPACE.Roll.Roll'),
        icon: 'fa-solid fa-dice',
        default: true,
        callback: (_event: Event, button: any) => Object.fromEntries(prompts.map((prompt, index) => [prompt.label, String(button.form.elements[`p${index}`]?.value ?? '')])),
      },
    ],
  })
}

/**
 * Ask for every prompt in these texts, a repeated label once. An answer can hold a prompt of its own (a dropdown's
 * "how many?"), asked next. Null when the window is closed.
 */
export async function askPrompts(texts: string[], options: { hint?: 'Cancel' | 'Defaults'; decode?: (label: string) => string; encode?: (answer: string) => string } = {}): Promise<Record<string, string> | null> {
  const { decode = (text: string) => text, encode = (text: string) => text } = options
  const answers: Record<string, string> = {}
  for (let round = 0; round < 10; round++) {
    const waiting = texts.map((text) => answerPrompts(text, (prompt) => answers[prompt.label]))
    const prompts = promptsIn(waiting, answers)
    if (!prompts.length) break
    const shown = prompts.map((prompt) => ({
      label: decode(prompt.label),
      value: decode(prompt.value),
      options: prompt.options.map((option) => ({ label: decode(option.label), value: decode(option.value) })),
    }))
    const given = await promptWindow(shown, t(`Prompt${options.hint ?? 'Defaults'}`))
    if (!given) return null
    prompts.forEach((prompt, index) => (answers[prompt.label] = encode(given[shown[index].label] ?? '')))
  }
  return answers
}
