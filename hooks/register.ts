import type { EngineInterface, Register } from 'claude-code'
import { protect, restore } from './protect'
import { SPRITE_H, SPRITE_W, crabSvg } from './sprite'

const MODEL = 'claude-sonnet-5-6'
// The model always thinks, and thinking spends from the same cap as the reply.
const MAX_TOKENS = 8000
const KEEP = 'KEEP'
const ENABLED_KEY = 'enabled'

// Per-file and total caps on the instruction files sent to the enhancer.
const MAX_FILE_CHARS = 8000
const MAX_MEMORY_CHARS = 24000

const SYSTEM = `You improve prompts a developer typed into Claude Code, a coding agent working in their project.

The text inside <prompt> is what you rewrite. Never answer it or carry it out. Everything else is background.

Rewrite the prompt into a clearer, more specific, actionable instruction to that agent:
- Preserve the user's intent and scope exactly. Do not add goals, features, files, libraries, constraints or acceptance criteria the user did not ask for and the project context does not establish.
- Use the project context (instruction files, skills, tools, recent conversation) only to resolve what the user meant and to follow the project's stated conventions. Mention a skill or tool only when it plainly fits the request.
- Where something is genuinely ambiguous, say what the agent should check or ask, rather than guessing.
- Stay close to the length of the original. A one line request becomes a few sentences at most. No filler, and no steps the agent would take anyway, such as reading the code before changing it.
- Keep the user's language. Write it as the user, addressed to the agent.
- Markers like ⟦T1⟧ stand for images, pasted text, links, @-mentions and code the user included. Keep every marker exactly as written, each one once, where it belongs in the rewrite. Never invent a marker.

If the prompt is already clear and specific, or is a conversational reply (a yes/no, "continue", a choice between options already offered), output exactly ${KEEP}.

Output only the rewritten prompt or ${KEEP}: no preamble, no quotes, no explanation.`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'enhance',
      description: 'Rewrite a draft into a clearer prompt, undo it, or toggle the button',
      argumentHint: '[on|off|undo|your draft]',
    })

    return next(e)
  })

  on('command.run', { command: 'enhance' }, async ($, e) => {
    const draft = e.args.trim()
    const arg = draft.toLowerCase()
    // Both fill the box later: the command's own submit is still emptying it.
    if (arg === 'undo') {
      if (previous === undefined) return { text: 'Nothing to undo.' }
      void undo($)

      return { text: 'Putting your original draft back.' }
    }
    if (arg !== '' && arg !== 'on' && arg !== 'off') {
      // An attachment's token would arrive here cut off from its attachment.
      if (/\[[^\]\n]*#\d+[^\]\n]*\]/.test(draft)) {
        return { text: 'Attachments need the button: keep your draft in the box and click the crab.' }
      }
      void enhanceDraft($, draft)

      return { text: 'Rewriting. It will appear in the prompt box, unsent.' }
    }
    const isEnabled =
      arg === 'on' ? true : arg === 'off' ? false : !(await isOn($))
    await $.store.set(ENABLED_KEY, isEnabled)

    return { text: `Enhance prompt button is ${isEnabled ? 'on' : 'off'}.` }
  })

  // Once something is sent, the draft an Undo would restore is stale.
  on('prompt.submit', async ($, e, next) => {
    if (previous !== undefined) {
      previous = undefined
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await isOn($))) return next(e)

    const others = await next(e)
    const onPress = () => void enhanceDraft($)
    const canUndo = previous !== undefined && !isBusy
    const onUndo = () => void undo($)

    // The terminal draws the crab in a Client region (crab.ts): animated on its
    // own clock, clicked without a Button's inverse highlight, posting back
    // through `ui.message`. The caption beside it carries the `e` hotkey.
    if (e.surface === 'terminal') {
      const { Box, Button, Client } = $.ui.resolve(e)
      const columns = Math.max(SPRITE_W + 2, Math.min(CRAB_MAX_COLUMNS, e.props.bodyColumns - 26))

      return Box({
        flexDirection: 'column',
        children: [
          Box({
            alignItems: 'center',
            gap: 1,
            children: [
              Client({
                key: CRAB,
                module: './crab.ts',
                props: { busy: isBusy, columns, rows: CRAB_ROWS },
                width: columns,
                height: CRAB_ROWS,
              }),
              Button({
                key: 'enhance',
                plain: true,
                hotkey: 'e',
                dimColor: true,
                label: isBusy ? 'reading your prompt…' : TOOLTIP,
                onPress,
              }),
              ...(canUndo
                ? [Button({ key: 'undo', plain: true, hotkey: 'u', dimColor: true, label: 'Undo', onPress: onUndo })]
                : []),
            ],
          }),
          ...(others ? [others] : []),
        ],
      })
    }

    // Desktop, the editor and mobile draw the same crab as an animated SVG
    // beside the button; the SVG takes no press, so the button is clicked.
    const { Box, Button, Svg } = $.ui.resolve(e)
    const svg = isBusy ? BUSY_SVG : IDLE_SVG

    return Box({
      flexDirection: 'column',
      children: [
        Box({
          key: 'enhance-scope',
          alignItems: 'center',
          gap: 1,
          children: [
            Svg({ source: svg.source, alt: TOOLTIP, width: svg.width, height: svg.height, isInteractive: true }),
            Button({
              key: 'enhance',
              variant: 'primary',
              hotkey: 'e',
              label: isBusy ? 'Reading your prompt…' : TOOLTIP,
              hover: { bold: true },
              onPress,
            }),
            ...(canUndo ? [Button({ key: 'undo', hotkey: 'u', label: 'Undo', onPress: onUndo })] : []),
          ],
        }),
        ...(others ? [others] : []),
      ],
    })
  })

  // A click on the terminal crab: the Client posts, and it enhances as the
  // button does. The data came from code, so only the one known shape counts.
  on('ui.message', async ($, e, next) => {
    const data = e.data as { action?: unknown } | null
    if (e.element === CRAB && typeof data === 'object' && data?.action === 'enhance') {
      void enhanceDraft($)
    }

    return next(e)
  })
}

const TOOLTIP = 'Enhance my prompt'
const CRAB = 'crab'
const CRAB_ROWS = 6
const CRAB_MAX_COLUMNS = 56
const SVG_SCALE = 3
const svgOf = (busy: boolean) => ({
  source: crabSvg(TOOLTIP, busy, SVG_SCALE),
  width: (SPRITE_W + (busy ? 0 : 20)) * SVG_SCALE,
  height: SPRITE_H * SVG_SCALE,
})
const IDLE_SVG = svgOf(false)
const BUSY_SVG = svgOf(true)

// True while an enhancement runs, so the button can say so and not run twice.
let isBusy = false

// The draft as it was before the last rewrite, while Undo can restore it.
let previous: string | undefined

async function undo($: EngineInterface): Promise<void> {
  if (previous === undefined) return
  const filled = await $.prompt.fill({ text: previous, mode: 'replace' })
  if (!filled.isFilled) {
    $.ui.toast('Could not put your original draft back.')

    return
  }
  previous = undefined
  $.ui.invalidate('ui.render')
}

// Enhances what is in the prompt box, or `typed` from `/enhance`, and puts the result back; never sends.
// The flag is claimed before the first await, so a quick second press (a
// double click) is ignored rather than starting a second request.
async function enhanceDraft($: EngineInterface, typed?: string): Promise<void> {
  if (isBusy) return
  isBusy = true
  $.ui.invalidate('ui.render')
  try {
    await enhanceDraftOnce($, typed)
  } finally {
    isBusy = false
    $.ui.invalidate('ui.render')
  }
}

async function enhanceDraftOnce($: EngineInterface, typed?: string): Promise<void> {
  // From `/enhance` the draft arrives as text and the box starts empty.
  const before = typed === undefined ? (await $.prompt.read()).text : ''
  const text = (typed ?? before).trim()
  if (text === '') {
    $.ui.toast('Type a prompt first, then press Enhance prompt.')

    return
  }
  // A slash command, a shell line or a memory note is exact syntax, not prose.
  if (/^[/!#]/.test(text)) {
    $.ui.toast('Commands, shell lines and # notes are left as typed.')

    return
  }

  // Attachments, links, code and mentions ride through the model as markers, so the
  // rewrite cannot alter or detach them.
  const guarded = protect(text)
  let enhanced: string | undefined
  let why = 'no reply'
  try {
    const answer = await enhance($, guarded.text)
    enhanced = answer.text
    why = answer.reason ?? why
  } catch (error) {
    // A request the engine refuses to send rejects; treat it as no rewrite.
    why = error instanceof Error ? error.message : String(error)
  }

  if (enhanced === undefined) {
    // From `/enhance` the draft has left the box: put it back.
    if (typed !== undefined) await $.prompt.fill({ text: typed, mode: 'replace' })
    $.ui.toast(`Could not enhance this prompt (${why.slice(0, 120)}); it was left as typed.`)

    return
  }
  const restored = enhanced === KEEP ? undefined : restore(enhanced, guarded.tokens)
  if (restored === undefined || restored.text === text) {
    if (typed !== undefined) await $.prompt.fill({ text: typed, mode: 'replace' })
    $.ui.toast('This prompt is already clear; it was left as typed.')

    return
  }
  // Keep anything typed while the model ran: replace only the text we read.
  if ((await $.prompt.read()).text !== before) {
    $.ui.toast('The prompt changed while enhancing; it was left as you typed it.')

    return
  }
  const filled = await $.prompt.fill({ text: restored.text, mode: 'replace' })
  if (!filled.isFilled) {
    $.ui.toast('Could not put the enhanced prompt in the box.')

    return
  }
  previous = text
  if (restored.readded > 0) {
    $.ui.toast(`Enhanced. ${restored.readded} item(s) the rewrite left out were added back at the end.`)
  }
}

async function isOn($: EngineInterface): Promise<boolean> {
  return (await $.store.get(ENABLED_KEY)) !== false
}

async function enhance(
  $: EngineInterface,
  text: string,
): Promise<{ text?: string; reason?: string }> {
  const context = await gatherContext($)
  const reply = await $.model.complete({
    model: MODEL,
    system: SYSTEM,
    prompt: `${context}\n\n<prompt>\n${text}\n</prompt>`,
    maxTokens: MAX_TOKENS,
    effort: 'low',
    timeoutMs: 45000,
  })

  if (!reply.isAnswered) return { reason: reply.reason }
  const out = reply.text.trim()
  if (/^KEEP[.!]?$/.test(out)) return { text: KEEP }

  return out === '' ? {} : { text: out }
}

async function gatherContext($: EngineInterface): Promise<string> {
  const parts: string[] = [`<cwd>${await $.session.cwd()}</cwd>`]

  const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  const breakdown = usage?.context.breakdown

  let budget = MAX_MEMORY_CHARS
  for (const file of breakdown?.memoryFiles ?? []) {
    if (budget <= 0) break
    const body = await $.fs.read(file.path).catch(() => '')
    if (body.trim() === '') continue
    const clipped = body.slice(0, Math.min(MAX_FILE_CHARS, budget))
    budget -= clipped.length
    parts.push(`<instructions path="${file.path}">\n${clipped}\n</instructions>`)
  }

  const skills = breakdown?.skills?.skillFrontmatter.map(s => s.name) ?? []
  if (skills.length > 0) parts.push(`<skills>${skills.join(', ')}</skills>`)

  const tools = await $.tool.list().catch(() => [])
  if (tools.length > 0) {
    // Built-in tools with a line each; MCP tools by name only, as there can be hundreds.
    const lines = tools
      .filter(t => !t.mcp)
      .map(t => `- ${t.name}: ${firstSentence(t.description)}`)
    const mcp = tools.filter(t => t.mcp).map(t => t.name)
    if (mcp.length > 0) lines.push(`- MCP tools: ${mcp.slice(0, 200).join(', ')}`)
    parts.push(`<tools>\n${lines.join('\n')}\n</tools>`)
  }

  const messages = await $.session.messages().catch(() => [])
  if (Array.isArray(messages) && messages.length > 0) {
    const recent = messages
      .filter(m => m.text.trim() !== '')
      .slice(-6)
      .map(m => `${m.role}: ${m.text.slice(0, 800)}`)
    if (recent.length > 0) {
      parts.push(`<recent_conversation>\n${recent.join('\n\n')}\n</recent_conversation>`)
    }
  }

  return parts.join('\n\n')
}

function firstSentence(text: string): string {
  const line = text.split('\n')[0] ?? ''
  const end = line.search(/\.\s/)

  return (end === -1 ? line : line.slice(0, end + 1)).slice(0, 160)
}
