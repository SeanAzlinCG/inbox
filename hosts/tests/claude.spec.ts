import { expect, test } from 'bun:test'
import { register } from '../../hooks/register'
import { pressFileText } from '../../core/remote/herdr-press-write'
import { NO_HOLDS, SETTLED_MS } from '../../core/view/timing'

type Event = Record<string, unknown>
type Handler = (engine: unknown, event: Event, next: (event: Event) => Promise<Event>) => Promise<Event>

function claude(env: Record<string, string> = { HC_TERMINAL_ID: 'term-1' }) {
  const hooks = new Map<string, Handler>()
  const subscribe = (event: string, filter: Event | Handler, handler?: Handler) => {
    if (typeof filter === 'function') hooks.set(event, filter)
    else hooks.set(`${event}:${filter.tool ?? filter.command}`, handler!)
  }
  register(subscribe as unknown as Parameters<typeof register>[0], {})
  const files = new Map<string, string>()
  const dirs = new Set(['/app'])
  const links = new Set<string>()
  const timers = new Set<() => void>()
  const tools: string[] = []
  const commands: string[] = []
  const ran: string[][] = []
  const prompts: { text: string; asUser: boolean }[] = []
  let now = 1800000000000
  const engine = {
    session: { id: async () => id, root: async () => '/project' },
    env: { get: async (name: string) => name === 'HERDR_APP_HOME' ? '/app' : env[name] },
    ui: { log: async () => {} },
    prompt: {
      submit: async (input: { text: string; asUser: boolean }) => {
        prompts.push(input)
        return { text: input.text }
      },
    },
    command: { register: async ({ name }: { name: string }) => commands.push(name) },
    tool: { register: async ({ name }: { name: string }) => tools.push(name) },
    clock: {
      now: async () => now,
      every: (_ms: number, tick: () => void) => {
        timers.add(tick)
        return { cancel: () => timers.delete(tick) }
      },
    },
    fs: {
      exists: async (path: string) => dirs.has(path) || files.has(path),
      stat: async (path: string) => {
        if (!dirs.has(path) && !files.has(path)) throw new Error('ENOENT')
        return { kind: dirs.has(path) ? 'dir' : 'file', isLink: links.has(path), size: files.get(path)?.length ?? 0 }
      },
      list: async (path: string) => {
        if (!dirs.has(path)) throw new Error('ENOENT')
        return [...files.keys()].filter(key => key.startsWith(`${path}/`)).map(key => ({
          name: key.slice(path.length + 1), kind: 'file', isLink: links.has(key), size: files.get(key)!.length,
        }))
      },
      read: async (path: string) => {
        if (!files.has(path)) throw new Error('ENOENT')
        return files.get(path)!
      },
      write: async (path: string, text: string) => { files.set(path, text) },
    },
    process: {
      run: async (argv: string[]) => {
        ran.push(argv)
        const path = argv.at(-1)!
        switch (argv[0]!.split('/').at(-1)) {
          case 'mkdir': dirs.add(path); break
          case 'mv': {
            const from = argv.at(-2)!
            if (!files.has(from)) throw new Error('ENOENT')
            files.set(path, files.get(from)!)
            files.delete(from)
            break
          }
          case 'rm': files.delete(path); break
          case 'rmdir': dirs.delete(path); break
          case 'hc': break
          default: throw new Error('Unexpected command')
        }
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    },
  }
  let id = 'session-1'
  const emit = (event: string, input: Event, result: Event = {}) => {
    const key = input.tool ?? input.command
    return hooks.get(key ? `${event}:${key}` : event)!(engine, input, async () => result)
  }
  return {
    files, dirs, links, tools, commands, timers, ran, emit, prompts,
    now: () => now,
    async poll(ms = 0) {
      now += ms
      for (const tick of timers) await tick()
    },
    start: (isInteractive = true, surface: string | null = 'terminal') => emit('session.start', { isInteractive, surface }),
    end: (reason = 'prompt_input_exit') => emit('session.end', { sessionId: id, reason }),
    load: (next: string) => { id = next; return emit('session.load', {}, { id }) },
    current: () => JSON.parse(files.get(`/app/inbox/sessions/${id}.json`)!),
  }
}

const record = { tool: 'mcp__inbox__record', kind: 'question', ask: 'Which color?', options: ['Blue', 'Green'] }

test('Claude publishes and closes an item, switches sessions and stops polling on exit', async () => {
  const c = claude()
  await c.start()
  expect(c.current()).toMatchObject({ terminal: 'term-1', sessionId: 'session-1' })
  expect(c.tools).toContain('record')
  expect(c.tools).toContain('close')
  expect(c.tools).toContain('order_prs')
  expect(c.commands).toContain('inbox')
  expect(c.timers.size).toBe(1)
  await c.emit('turn.start', {})
  await c.emit('tool.call', { ...record, agentId: 'child' })
  expect(c.current().session.ledger.items).toEqual([])
  const added = await c.emit('tool.call', record)
  const item = c.current().session.ledger.items[0]
  expect(item.ask).toBe('Which color?')
  expect(added.result).toContain(item.id)
  await c.emit('tool.call', { tool: 'mcp__inbox__close', id: item.id, answer: 'Blue' })
  await c.emit('turn.complete', { reason: 'answer', answer: 'I chose blue.' })
  expect(c.current().session.ledger.items).toEqual([])
  expect(c.current().session.ledger.closed[0].outcome).toBe('Blue')
  await c.end('clear')
  expect(c.files.has('/app/inbox/sessions/session-1.json')).toBe(false)
  await c.load('session-2')
  expect(c.current().session.ledger.closed).toEqual([])
  expect(c.timers.size).toBe(1)
  await c.end()
  expect(c.files.has('/app/inbox/sessions/session-2.json')).toBe(false)
  expect(c.timers.size).toBe(0)
})

test('Claude submits the local press as a user message only after the undo window', async () => {
  const c = claude()
  await c.start()
  await c.emit('tool.call', { tool: record.tool, kind: 'task', ask: 'Please sign in' })
  const id = c.current().session.ledger.items[0].id
  const path = '/app/inbox/presses/session-1/press.json'
  c.files.set(path, pressFileText('press', c.now(), { action: 'done', id }, NO_HOLDS))
  await c.poll()
  expect(c.prompts).toEqual([])
  await c.poll(SETTLED_MS + 1)
  await c.poll()
  expect(c.prompts).toEqual([{ text: 'Done: Please sign in', asUser: true }])
  expect(c.files.has(path)).toBe(false)
  await c.end()
})

test('Claude stays inactive in unattended, desktop, remote and non-Herdr sessions', async () => {
  for (const [c, interactive, surface] of [
    [claude(), false, 'terminal'], [claude(), true, 'desktop'], [claude({}), true, 'terminal'],
    [claude({ HC_TERMINAL_ID: 'term-1', SSH_CONNECTION: 'remote' }), true, 'terminal'],
  ] as const) {
    await c.start(interactive, surface)
    await c.load('session-2')
    await c.emit('tool.call', record)
    await c.end()
    expect(c.tools).toEqual([])
    expect(c.commands).toEqual([])
    expect(c.files.size).toBe(0)
    expect(c.timers.size).toBe(0)
    expect(c.ran).toEqual([])
  }
})

test('Claude does not publish or remove files through a linked inbox directory', async () => {
  const c = claude()
  c.dirs.add('/app/inbox')
  c.links.add('/app/inbox')
  await c.start()
  await c.end()
  expect(c.files.size).toBe(0)
  expect(c.ran).toEqual([])
})
