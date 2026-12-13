import type { EngineInterface, Register, Timer } from 'claude-code'
import { type Run, TIMED_OUT_CODE, UNSTARTABLE_CODE } from '../core/domain/gh'
import { CLAUDE_CODE } from '../core/domain/model-text'
import { herdrTarget, type HerdrTarget } from '../core/remote/herdr'
import { agentTools, type AgentTool } from '../core/runtime/tools'
import { createHost, type Host } from '../hosts/session'
import { type FileCalls, sessionFiles } from './files'

type Terminal = Extract<HerdrTarget, { kind: 'terminal' }> & { appHome: string }

async function localTerminal($: EngineInterface): Promise<Terminal | null> {
  const HC_TERMINAL_ID = await $.env.get('HC_TERMINAL_ID')
  if (!HC_TERMINAL_ID || /^-|[\s\p{Cc}]/u.test(HC_TERMINAL_ID)) return null
  const [HERDR_APP_HOME, HOME, ssh, tty, remote, child] = await Promise.all([
    $.env.get('HERDR_APP_HOME'), $.env.get('HOME'), $.env.get('SSH_CONNECTION'), $.env.get('SSH_TTY'),
    $.env.get('CLAUDE_CODE_REMOTE'), $.env.get('CLAUDE_CODE_CHILD_SESSION'),
  ])
  if (ssh || tty || remote || child) return null
  const target = herdrTarget({ HC_TERMINAL_ID, HERDR_APP_HOME, HOME })
  if (target?.kind !== 'terminal' || !target.appHome) return null
  const appHome = target.appHome.replace(/\/+$/, '')
  if (!appHome || /(?:^|\/)\.{1,2}(?:\/|$)|\p{Cc}/u.test(appHome)) return null
  return { ...target, appHome }
}

type Engine = {
  run: Run
  fs: FileCalls
  id(): Promise<string>
  cwd(): Promise<string>
  now(): Promise<number>
  every(tick: () => void): Timer
  log(text: string): void
  submit(text: string): Promise<string | null>
}

// Claude's mod loader requires literal engine calls and only accepts $ in top-level helpers in this file.
function engine($: EngineInterface): Engine {
  const run: Run = async (argv, options) => {
    const start = await $.clock.now()
    try {
      const { exitCode, stdout, stderr } = await $.process.run(argv, options)
      return { code: exitCode, stdout, stderr }
    } catch (error) {
      const code = (await $.clock.now()) - start >= options.timeoutMs ? TIMED_OUT_CODE : UNSTARTABLE_CODE
      return { code, stdout: '', stderr: error instanceof Error ? error.message : String(error) }
    }
  }
  return {
    run,
    id: () => $.session.id(),
    cwd: () => $.session.root(),
    now: () => $.clock.now(),
    every: (tick: () => void) => $.clock.every(500, tick),
    log: (text: string) => void $.ui.log(text, { to: 'debug' }),
    submit: async text => (await $.prompt.submit({ text, asUser: true })).drop ?? null,
    fs: {
      stat: (path: string) => $.fs.stat(path),
      exists: (path: string) => $.fs.exists(path),
      list: (path: string) => $.fs.list(path),
      read: (path: string) => $.fs.read(path),
      write: (path: string, text: string) => $.fs.write(path, text),
    },
  }
}

type Active = { id: string; host: Host; timer?: Timer }

export const register: Register = on => {
  let target: Terminal | null = null
  let active: Active | undefined
  let generation = 0

  async function stop() {
    generation++
    const old = active
    active = undefined
    old?.timer?.cancel()
    await old?.host.stop()
  }

  async function attach(api: Engine) {
    if (!target) return
    const before = generation
    const id = await api.id()
    if (generation !== before) return
    if (active?.id === id) return active
    const revision = generation + 1
    await stop()
    if (generation !== revision) return
    const storage = await sessionFiles(api.fs, api.run, target.appHome, id)
    const cwd = await api.cwd()
    if ((await api.id()) !== id || generation !== revision) return
    const current = async () => (await api.id()) === id && active === session
    const host = createHost({
      host: 'claude', id, cwd, target, ...storage,
      run: api.run, now: api.now, log: api.log,
      async send(text) {
        if (!(await current())) return 'The Claude session changed.'
        try {
          return await api.submit(text)
        } catch {
          return 'Claude could not accept the message.'
        }
      },
    })
    const session: Active = { id, host }
    await host.start()
    if (generation !== revision) {
      await host.stop()
      return
    }
    active = session
    let polling = false
    session.timer = api.every(async () => {
      if (polling || active !== session) return
      polling = true
      try {
        if (await current()) await host.poll()
      } finally {
        polling = false
      }
    })
    return session
  }

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    if (!e.isInteractive || e.surface !== 'terminal') return result
    target = await localTerminal($)
    if (!target) return result
    try {
      if (!(await attach(engine($)))) return result
    } catch {
      target = null
      await $.ui.log('Inbox could not start in this Herdr terminal.', { to: 'debug' })
      return result
    }
    for (const tool of agentTools(CLAUDE_CODE)) await $.tool.register({ ...tool, isDeferred: false })
    await $.command.register({ name: 'inbox', description: 'Open the Inbox pane in Herdr', immediate: true })
    return result
  })

  on('session.end', async (_$, e, next) => {
    if (e.reason !== 'clear' && e.reason !== 'resume') target = null
    await stop()
    return next(e)
  })

  // /clear, /resume and /branch bind a new conversation without another session.start.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    if (target && result.id !== undefined) await attach(engine($))
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (target && !e.agentId) {
      const session = await attach(engine($))
      await session?.host.turn(true)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const session = active
    const result = await next(e)
    if (!e.agentId && session && session.id === (await $.session.id()) && active === session) {
      await session.host.turn(false)
      if (active === session && e.reason === 'answer' && e.answer) await session.host.track(e.answer)
    }
    return result
  })

  async function call(name: AgentTool, event: { agentId?: string }, api: Engine) {
    const session = active
    if (!session || event.agentId || session.id !== (await api.id()) || active !== session)
      return { result: 'Inbox is only available to the active Herdr session.' }
    return { result: await session.host.tool(name, event as Record<string, unknown>) }
  }
  on('tool.call', { tool: 'mcp__inbox__record' }, async ($, e) => call('record', e, engine($)))
  on('tool.call', { tool: 'mcp__inbox__close' }, async ($, e) => call('close', e, engine($)))
  on('tool.call', { tool: 'mcp__inbox__order_prs' }, async ($, e) => call('order_prs', e, engine($)))
  on('command.run', { command: 'inbox' }, async ($, e, next) => {
    if (!target || e.origin.kind !== 'composer') return next(e)
    const session = await attach(engine($))
    return session ? { text: await session.host.open() } : {}
  })
}
