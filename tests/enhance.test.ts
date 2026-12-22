import type { Engine } from 'claude-code/testing'
import type { On, SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const typed = (text: string) =>
  ({ text, wait: false, origin: { kind: 'composer' } }) as const

const ENHANCED = 'Fix the failing login test in auth.test.ts and run it.'
// A model reply that stands for a request the engine refuses to send.
const REFUSED = '<refused>'
const SURFACES = ['terminal', 'desktop'] as const

const BAND = {
  plugin: 'prompt-enhancer',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

// Where the project is and what its instruction files hold, as the engine
// reports them: on another machine, other paths in another style.
type Project = { cwd: string; memory: Record<string, string> }
const NO_PROJECT: Project = { cwd: 'C:/project', memory: {} }

// The world beneath the mod: a project, a prompt box holding `draft`, a model
// that answers `reply` (fails when undefined; waits for `gate` when given),
// and records of what reached the box, the model and the session.
function world(
  on: On,
  draft: string,
  reply: string | undefined,
  stored?: Record<string, unknown>,
  project: Project = NO_PROJECT,
  gate?: Promise<void>,
) {
  mock.store(on, stored)
  const filled: string[] = []
  const entered: string[] = []
  const asked: string[] = []
  const models: string[] = []
  const toasts: string[] = []
  const box = { text: draft }
  // Set by a test to stand for the person typing while the model runs.
  const during = { typed: undefined as string | undefined }

  // The engine draws nothing of its own in the band.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({ children: [] }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: project.cwd }))
  on('session.usage', () => {
    const memoryFiles = Object.keys(project.memory).map(path => ({
      path,
      type: 'Project',
      tokens: 1,
    }))
    if (memoryFiles.length === 0) return { deny: 'no breakdown in tests' }
    // Only the fields the mod reads; the rest of the breakdown is the engine's.
    const usage = { context: { window: 200000, breakdown: { memoryFiles } } }

    return { value: usage as unknown as SessionUsage }
  })
  on('fs.read', ($, e) => {
    // The engine resolves a path on its own platform before reading it (a
    // POSIX path gains a drive on Windows): match on the path's own spelling.
    // A Windows path read on a POSIX host arrives prefixed with the cwd, so
    // match on how the path ends.
    const spelling = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
    const key = Object.keys(project.memory).find(k => spelling(e.path).endsWith(spelling(k)))
    const body = key === undefined ? undefined : project.memory[key]

    return body === undefined ? { deny: 'no such file' } : { value: body }
  })
  on('tool.list', () => ({
    value: [{ name: 'Read', description: 'Reads a file. More.', mcp: false }],
  }))
  on('session.messages', () => ({ value: [] }))
  on('ui.toast', ($, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('prompt.read', () => ({ value: { text: box.text, cursor: box.text.length } }))
  on('model.complete', async ($, e) => {
    asked.push(e.prompt as string)
    models.push(e.model)
    if (gate) await gate
    if (during.typed !== undefined) box.text = during.typed
    const usage = {
      input_tokens: 1,
      output_tokens: 1,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    }
    if (reply === REFUSED) return { deny: 'model blocked' }
    if (reply === undefined) {
      return { value: { isAnswered: false as const, reason: 'empty-reply' as const, usage } }
    }

    return { value: { isAnswered: true as const, text: reply, usage } }
  })
  on('prompt.fill', ($, e) => {
    filled.push(e.text)
    box.text = e.text

    return { isFilled: true }
  })
  on('prompt.submit', ($, e) => {
    entered.push(e.text)

    return { text: e.text }
  })

  return { filled, entered, asked, models, toasts, box, during }
}

async function pressEnhance($: Engine, surface: (typeof SURFACES)[number]) {
  const ui = await $.ui.mount({ ...BAND, surface })
  await ui.press({ key: 'enhance' })
  await ui.unmount()
}

test('Enter sends the prompt as typed, with no enhancement', async ($, on) => {
  const w = world(on, '', ENHANCED)

  await $.prompt.submit(typed('fix the test'))

  expect(w.entered).toEqual(['fix the test'])
  expect(w.asked).toEqual([])
  expect(w.filled).toEqual([])
})

test('the button enhances the draft into the box and sends nothing', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  for (const surface of SURFACES) {
    w.box.text = 'fix the test'
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ key: 'enhance' })).toBeDefined()
    await ui.press({ key: 'enhance' })
    await ui.unmount()
  }

  expect(w.filled).toEqual([ENHANCED, ENHANCED])
  expect(w.entered).toEqual([])
  expect(w.asked[0]).toContain('<prompt>\nfix the test\n</prompt>')
  expect(w.asked[0]).toContain('- Read: Reads a file.')

  // The reviewed draft goes out through the normal Enter, unchanged.
  await $.prompt.submit(typed(w.box.text))
  expect(w.entered).toEqual([ENHANCED])
  expect(w.asked.length).toBe(2)
})

test('an empty box asks for a prompt and calls no model', async ($, on) => {
  const w = world(on, '   ', ENHANCED)

  await pressEnhance($, 'terminal')

  expect(w.asked).toEqual([])
  expect(w.filled).toEqual([])
  expect(w.toasts[0]).toContain('Type a prompt first')
})

test('a clear prompt is left as typed', async ($, on) => {
  const w = world(on, 'yes', 'KEEP')

  await pressEnhance($, 'terminal')

  expect(w.filled).toEqual([])
  expect(w.box.text).toBe('yes')
  expect(w.toasts[0]).toContain('already clear')
})

for (const [name, reply] of [
  ['failed', undefined],
  ['refused', REFUSED],
] as const) {
  test(`a ${name} enhancement leaves the prompt as typed`, async ($, on) => {
    const w = world(on, 'fix the test', reply)

    await pressEnhance($, 'terminal')

    expect(w.filled).toEqual([])
    expect(w.entered).toEqual([])
    expect(w.box.text).toBe('fix the test')
    expect(w.toasts[0]).toContain('Could not enhance')
  })
}

test('text typed while enhancing is not overwritten', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)
  w.during.typed = 'fix the test in auth'

  await pressEnhance($, 'terminal')

  expect(w.filled).toEqual([])
  expect(w.box.text).toBe('fix the test in auth')
})

test('/enhance off hides the button, and /enhance on shows it again', async ($, on) => {
  world(on, 'fix the test', ENHANCED)
  const run = (args: string) =>
    $.command.run({
      command: 'enhance',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 80 },
    })

  await run('off')
  let ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'enhance' })).toBeUndefined()
  await ui.unmount()

  await run('on')
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'enhance' })).toBeDefined()
  await ui.unmount()
})

test('an off setting stored by an earlier session holds', async ($, on) => {
  world(on, 'fix the test', ENHANCED, { enabled: false })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'enhance' })).toBeUndefined()
  await ui.unmount()
})

test('instruction files are read by the paths the engine reports, in any style', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED, undefined, {
    cwd: '/home/dev/app',
    memory: {
      '/home/dev/app/CLAUDE.md': 'Use pnpm.',
      'D:\\work\\app\\.claude\\CLAUDE.md': 'Tests use vitest.',
    },
  })

  await pressEnhance($, 'terminal')

  expect(w.asked[0]).toContain('<cwd>/home/dev/app</cwd>')
  expect(w.asked[0]).toContain('<instructions path="/home/dev/app/CLAUDE.md">\nUse pnpm.')
  expect(w.asked[0]).toContain('Tests use vitest.')
  expect(w.filled).toEqual([ENHANCED])
})

test('/enhance with no argument toggles, and the band follows the stored choice', async ($, on) => {
  world(on, 'fix the test', ENHANCED)
  const toggle = () =>
    $.command.run({
      command: 'enhance',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 80 },
    })
  const isShown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const found = await ui.find({ key: 'enhance' })
    await ui.unmount()

    return found !== undefined
  }

  expect(await toggle()).toEqual({ text: 'Enhance prompt button is off.' })
  expect(await isShown()).toBe(false)
  expect(await toggle()).toEqual({ text: 'Enhance prompt button is on.' })
  expect(await isShown()).toBe(true)
})

test('a second press while enhancing does not start a second request', async ($, on) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const w = world(on, 'fix the test', ENHANCED, undefined, NO_PROJECT, gate)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const first = ui.press({ key: 'enhance' })
  const second = ui.press({ key: 'enhance' })
  release()
  await Promise.all([first, second])
  await ui.unmount()

  expect(w.asked.length).toBe(1)
  expect(w.filled).toEqual([ENHANCED])
  expect(w.entered).toEqual([])
})

test('Enter after an enhancement sends the reviewed text once, unchanged', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  await pressEnhance($, 'desktop')
  await $.prompt.submit(typed(w.box.text + ' Keep it short.'))

  expect(w.entered).toEqual([ENHANCED + ' Keep it short.'])
  expect(w.asked.length).toBe(1)
})

test('the desktop draws the pixel crab as an SVG beside the button, and the button enhances', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const crab = await ui.find({ type: 'Svg' })
  expect(crab?.props.alt).toBe('Enhance my prompt')
  expect(String(crab?.props.source)).toContain('shape-rendering="crispEdges"')
  expect(String(crab?.props.source)).toContain('#D97757')
  expect((await ui.find({ key: 'enhance' }))?.props.label).toBe('Enhance my prompt')
  await ui.press({ key: 'enhance' })
  await ui.unmount()

  expect(w.filled).toEqual([ENHANCED])
  expect(w.entered).toEqual([])
})

// What the crab's Client region shows, as text.
async function crabText(ui: { find: (q: { in?: string }) => Promise<{ text: string } | undefined> }) {
  return (await ui.find({ in: 'crab' }))?.text ?? ''
}

test('the terminal draws the crab in a Client region beside the e caption, with no Svg', async ($, on) => {
  world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  const region = await ui.find({ type: 'Client', key: 'crab' })
  expect(region?.props.module).toBe('hooks/crab.ts')
  expect(region?.props.props).toMatchObject({ busy: false })
  const caption = await ui.find({ key: 'enhance' })
  expect(caption?.props.label).toBe('Enhance my prompt')
  expect(caption?.props.hotkey).toBe('e')
  expect(await crabText(ui)).toContain('▀')
  await ui.unmount()
})

test('the crab strolls while it waits', async ($, on) => {
  world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const before = await crabText(ui)
  await ui.advance(1500)
  expect(await crabText(ui)).not.toBe(before)
  await ui.unmount()
})

test('hovering the crab shows the tooltip, and clicking it enhances without sending', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.pointer({ type: 'move', x: 10, y: 4 })
  expect(await crabText(ui)).toContain('Enhance my prompt!')
  await ui.pointer({ type: 'down', x: 10, y: 4, button: 'left' })
  await ui.pointer({ type: 'up', x: 10, y: 4, button: 'left' })
  for (let i = 0; i < 100 && w.filled.length === 0; i++) await ui.redraw()
  await ui.unmount()

  expect(w.filled).toEqual([ENHANCED])
  expect(w.entered).toEqual([])
})

test('a click beside the crab, not on it, does nothing', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.pointer({ type: 'down', x: 50, y: 4, button: 'left' })
  await ui.pointer({ type: 'up', x: 50, y: 4, button: 'left' })
  await ui.unmount()

  expect(w.asked).toEqual([])
})

test('a message that is not the crab asking to enhance is ignored', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.post({ action: 'delete everything' })
  await ui.post('enhance')
  await ui.unmount()

  expect(w.asked).toEqual([])
})

test('while enhancing, the crab reads its book and the caption says so', async ($, on) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const w = world(on, 'fix the test', ENHANCED, undefined, NO_PROJECT, gate)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const idle = await crabText(ui)
  const press = ui.press({ key: 'enhance' })
  await ui.redraw()
  const caption = async () => String((await ui.find({ key: 'enhance' }))?.props.label)
  expect(await caption()).toContain('reading')
  expect((await ui.find({ type: 'Client', key: 'crab' }))?.props.props).toMatchObject({ busy: true })
  expect(await crabText(ui)).not.toBe(idle)
  release()
  await press
  // The enhancement settles across the host after the press resolves: redraw
  // (one crossing each) until the caption stops saying it is reading.
  for (let i = 0; i < 100; i++) {
    await ui.redraw()
    if (!(await caption()).includes('reading')) break
  }
  expect(w.filled).toEqual([ENHANCED])
  expect(await caption()).toBe('Enhance my prompt')
  await ui.unmount()
})

test('the desktop crab is animated, and reads while enhancing', async ($, on) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  world(on, 'fix the test', ENHANCED, undefined, NO_PROJECT, gate)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const idle = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(idle).toContain('@keyframes walk')
  expect(idle.length).toBeLessThan(131072)
  const press = ui.press({ key: 'enhance' })
  await ui.redraw()
  const busy = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(busy).not.toBe(idle)
  expect(busy).not.toContain('@keyframes walk')
  release()
  await press
  await ui.unmount()
})

const ATTACHED = 'fix the bug in [Image #1] like https://example.com/a?b=1 in @src/auth.ts'

test('images, links and @mentions reach the box exactly as typed', async ($, on) => {
  const w = world(on, ATTACHED, 'Fix the login bug shown in ⟦T1⟧, following ⟦T2⟧, in ⟦T3⟧.')

  await pressEnhance($, 'terminal')

  // The model never sees them, only markers, so it cannot alter them.
  expect(w.asked[0]).toContain('⟦T1⟧')
  expect(w.asked[0]).not.toContain('[Image #1]')
  expect(w.asked[0]).not.toContain('https://example.com/a?b=1')
  expect(w.filled).toEqual(['Fix the login bug shown in [Image #1], following https://example.com/a?b=1, in @src/auth.ts.'])
  expect(w.entered).toEqual([])
})

test('an attachment the rewrite drops is added back, and the person is told', async ($, on) => {
  const w = world(on, ATTACHED, 'Fix the login bug described at ⟦T2⟧.')

  await pressEnhance($, 'terminal')

  expect(w.filled).toEqual(['Fix the login bug described at https://example.com/a?b=1.\n\n[Image #1] @src/auth.ts'])
  expect(w.toasts.some(t => t.includes('added back'))).toBe(true)
})

test('a marker the model invents, or repeats, is dropped', async ($, on) => {
  const w = world(on, 'fix [Image #1]', 'Fix the bug in ⟦T1⟧⟦T7⟧ and again ⟦T1⟧.')

  await pressEnhance($, 'terminal')

  expect(w.filled).toEqual(['Fix the bug in [Image #1] and again .'])
})

const command = ($: Engine, args: string) =>
  $.command.run({
    command: 'enhance',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  })

// Redraws until `done`, for work a command starts and does not wait for.
async function settle($: Engine, done: () => boolean) {
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  for (let i = 0; i < 100 && !done(); i++) await ui.redraw()
  await ui.unmount()
}

test('the rewrite is asked of Sonnet 5.6', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  await pressEnhance($, 'terminal')

  expect(w.models).toEqual(['claude-sonnet-5-6'])
})

test('Undo puts the original draft back, and then leaves', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'undo' })).toBeUndefined()
  await ui.press({ key: 'enhance' })
  for (let i = 0; i < 100 && !(await ui.find({ key: 'undo' })); i++) await ui.redraw()
  await ui.press({ key: 'undo' })
  for (let i = 0; i < 100 && (await ui.find({ key: 'undo' })); i++) await ui.redraw()
  expect(await ui.find({ key: 'undo' })).toBeUndefined()
  await ui.unmount()

  expect(w.box.text).toBe('fix the test')
})

test('/enhance with text rewrites that text into the box', async ($, on) => {
  const w = world(on, '', ENHANCED)

  await command($, 'fix the test')
  await settle($, () => w.filled.length > 0)

  expect(w.asked[0]).toContain('<prompt>\nfix the test\n</prompt>')
  expect(w.box.text).toBe(ENHANCED)
  expect(w.entered).toEqual([])
})

test('/enhance undo restores the draft from before the rewrite', async ($, on) => {
  const w = world(on, 'fix the test', ENHANCED)

  await pressEnhance($, 'terminal')
  await settle($, () => w.filled.length > 0)
  w.box.text = ''
  await command($, 'undo')
  await settle($, () => w.filled.length > 1)

  expect(w.box.text).toBe('fix the test')
})

for (const draft of ['/review the auth module', '!git status', '# always use pnpm']) {
  test(`a command line (${draft}) is never rewritten`, async ($, on) => {
    const w = world(on, draft, ENHANCED)

    await pressEnhance($, 'terminal')

    expect(w.asked).toEqual([])
    expect(w.box.text).toBe(draft)
  })
}

test('code blocks and inline code are never shown to be rewritten', async ($, on) => {
  const draft = 'why does `a  ??= b` fail\n```\nTypeError: x  \n  at y\n```'
  const w = world(on, draft, 'Explain why ⟦T1⟧ fails with:\n⟦T2⟧')

  await pressEnhance($, 'terminal')

  expect(w.asked[0]).not.toContain('TypeError')
  expect(w.filled).toEqual(['Explain why `a  ??= b` fails with:\n```\nTypeError: x  \n  at y\n```'])
})

test('KEEP with a full stop still counts as KEEP', async ($, on) => {
  const w = world(on, 'yes', 'KEEP.')

  await pressEnhance($, 'terminal')

  expect(w.filled).toEqual([])
})
