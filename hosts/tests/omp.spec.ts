import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pressFolder, publishedSessionPath } from '../../core/remote/herdr'
import { pressFileText } from '../../core/remote/herdr-press-write'
import { NO_HOLDS } from '../../core/view/timing'
import { registerInbox } from '../../omp/src/host'

type Handler = (event: object, ctx: object) => Promise<void>
type Tool = {
  name: string
  execute(id: string, input: object, signal: undefined, update: undefined, ctx: object): Promise<{ content: { text: string }[] }>
}

function omp(home: string, terminal = 'term-1') {
  const handlers = new Map<string, Handler>()
  const tools = new Map<string, Tool>()
  const timers = new Set<() => Promise<void>>()
  const commands: string[][] = []
  const messages: string[] = []
  let active = ['read']
  const ctx = {
    cwd: home, mode: 'tui', hasUI: true, agent: { kind: 'main' },
    sessionManager: { getSessionId: () => 's1' },
    isIdle: () => true,
    setInterval(fn: () => Promise<void>) { timers.add(fn); return fn },
    clearTimer(fn: () => Promise<void>) { timers.delete(fn) },
  }
  const pi = {
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    registerCommand() {},
    registerTool(tool: Tool) { tools.set(tool.name, tool); active.push(tool.name) },
    getActiveTools: () => active,
    setActiveTools: (names: string[]) => { active = names },
    async exec(file: string, args: string[]) {
      commands.push([file, ...args])
      const response = { data: { viewer: { login: 'me' }, r0: { p0: {
        number: 1, title: 'Blue theme', url: 'https://github.com/example/repo/pull/1',
      } } } }
      return { code: 0, stdout: JSON.stringify(response), stderr: '' }
    },
    sendUserMessage: (text: string) => { messages.push(text) },
    logger: { warn: console.warn },
  }
  registerInbox(pi as never, { HC_TERMINAL_ID: terminal, HERDR_APP_HOME: home })
  return {
    ctx, timers, commands, messages, active: () => active,
    emit: (name: string, event = {}) => handlers.get(name)?.(event, ctx),
    tool: async (name: string, input: object) =>
      (await tools.get(name)!.execute('call', input, undefined, undefined, ctx)).content[0]!.text,
  }
}

test('a Herdr TUI publishes tool changes, ignores non-answer links and unpublishes on shutdown', async () => {
  const home = await mkdtemp(join(tmpdir(), 'omp-inbox-'))
  const host = omp(home)
  const file = publishedSessionPath(home, 's1')
  const read = () => Bun.file(file).json()
  try {
    await host.emit('session_start')
    expect(await read()).toMatchObject({ host: 'omp', terminal: 'term-1', sessionId: 's1' })
    expect(host.timers.size).toBe(1)
    await host.emit('agent_start')
    const ask = 'Which color should I use?'
    const answer = await host.tool('record', { kind: 'question', ask, options: ['Red', 'Blue'] })
    const { ledger, presence } = (await read()).session
    expect(presence.isTurnRunning).toBe(true)
    expect(ledger.items[0].ask).toBe(ask)
    const id = ledger.items[0].id
    expect(answer).toContain(id)
    await host.tool('close', { id, answer: 'Blue' })
    const link = 'https://github.com/example/repo/pull/1'
    await host.emit('message_end', { message: { role: 'user', content: [{ type: 'text', text: link }] } })
    await host.emit('message_end', { message: { role: 'assistant', content: [{ type: 'thinking', thinking: link }] } })
    await host.emit('agent_end', { messages: [] })
    const ended = (await read()).session
    expect(ended.presence.isTurnRunning).toBe(false)
    expect(ended.ledger.items).toEqual([])
    expect(ended.ledger.closed[0].id).toBe(id)
    expect(ended.ledger.prs).toEqual([])
    await host.emit('message_end', { message: { role: 'assistant', content: [{ type: 'text', text: link }] } })
    const path = join(pressFolder(home, 's1'), 'refresh.json')
    const press = pressFileText('refresh', Date.now(), { action: 'pr-refresh' }, NO_HOLDS)
    await Bun.write(path, press, { createPath: true })
    for (const tick of host.timers) await tick()
    const query = host.commands.find(args => args.includes('graphql'))
    expect(query).toContain('GH_NO_UPDATE_NOTIFIER=1')
    expect(query).toContain('GH_PROMPT_DISABLED=1')
    expect((await read()).session.prViews.views['example/repo#1'].title).toBe('Blue theme')
    expect(host.messages).toEqual([])
    await host.emit('session_clear')
    expect((await read()).session.ledger.closed).toEqual([])
    expect((await read()).session.prViews.views).toEqual({})
    host.ctx.hasUI = false
    await host.emit('session_shutdown')
    expect(host.timers.size).toBe(0)
    expect(await Bun.file(file).exists()).toBe(false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('outside Herdr, without a TUI or in a subagent, no inbox tools or publishing remain active', async () => {
  const home = await mkdtemp(join(tmpdir(), 'omp-inbox-'))
  try {
    for (const [terminal, overrides] of [['', {}], ['t', { hasUI: false }], ['t', { mode: 'rpc' }], ['t', { agent: { kind: 'sub' } }]] as const) {
      const host = omp(home, terminal)
      Object.assign(host.ctx, overrides)
      await host.emit('session_start')
      await host.emit('agent_start')
      if (terminal) await host.tool('record', { kind: 'task', ask: 'Log in' })
      expect(host.active()).toEqual(['read'])
      expect(host.commands).toEqual([])
      expect(host.timers.size).toBe(0)
      expect(await Bun.file(publishedSessionPath(home, 's1')).exists()).toBe(false)
    }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
