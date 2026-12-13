import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ExtensionAPI, ExtensionContext } from '@oh-my-pi/pi-coding-agent'
import { TIMED_OUT_CODE, UNSTARTABLE_CODE, type Run } from '../../core/domain/gh'
import { OMP } from '../../core/domain/model-text'
import { herdrTarget } from '../../core/remote/herdr'
import { pressFileProblem, type PressFiles, type PublishFiles } from '../../core/remote/herdr-app'
import { agentTools, isAgentTool } from '../../core/runtime/tools'
import { createHost, type Host } from '../../hosts/session'

const files: PublishFiles & PressFiles = {
  list: folder => readdir(folder),
  read: async path => {
    if (path.includes('/inbox/presses/')) {
      const problem = pressFileProblem(await lstat(path))
      if (problem) throw new Error(problem)
    }
    return readFile(path, 'utf8')
  },
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await writeFile(path, text, { mode: 0o600 })
  },
  move: rename,
  remove: path => rm(path, { force: true }),
  removeFolder: path => rm(path, { recursive: true, force: true }),
}

const interactive = (ctx: ExtensionContext) => ctx.hasUI && ctx.mode === 'tui' && ctx.agent?.kind !== 'sub'
const unavailable = 'Inbox requires an interactive omp session in a Herdr app terminal.'

type Live = {
  id: string
  host: Host
  waiting: Set<(error: string | null) => void>
  stop: () => Promise<void>
}

export function registerInbox(pi: ExtensionAPI, env: NodeJS.ProcessEnv): void {
  const target = herdrTarget(env)
  if (target?.kind !== 'terminal' || !target.appHome || env.SSH_CONNECTION || env.SSH_TTY) return
  if (/^-|[\s\p{Cc}]/u.test(target.terminal) || /(?:^|\/)\.{1,2}(?:\/|$)|\p{Cc}/u.test(target.appHome)) return

  const run: Run = async ([file, ...args], { cwd, timeoutMs, env }) => {
    try {
      // Keep gh's noninteractive settings local to this command, without using a shell.
      const opts = { cwd, timeout: timeoutMs }
      const result = env
        ? await pi.exec('/usr/bin/env', [...Object.entries(env).map(([k, v]) => `${k}=${v}`), file!, ...args], opts)
        : await pi.exec(file!, args, opts)
      const { code, stdout, stderr, killed } = result
      const missing = env && (code === 126 || code === 127)
      return { code: killed ? TIMED_OUT_CODE : missing ? UNSTARTABLE_CODE : code, stdout, stderr }
    } catch (err) {
      return { code: UNSTARTABLE_CODE, stdout: '', stderr: String(err) }
    }
  }
  const log = (text: string) => pi.logger.warn(`Inbox: ${text}`)
  let current: Live | undefined
  const live = (ctx: ExtensionContext) =>
    interactive(ctx) && current?.id === ctx.sessionManager.getSessionId() ? current : undefined

  const start = async (_event: unknown, ctx: ExtensionContext) => {
    if (!interactive(ctx)) {
      const active = pi.getActiveTools()
      const kept = active.filter(name => !isAgentTool(name))
      if (kept.length !== active.length) await pi.setActiveTools(kept)
      return
    }
    const id = ctx.sessionManager.getSessionId()
    if (current?.id === id) return
    await current?.stop()
    const waiting: Live['waiting'] = new Set()
    const host = createHost({
      host: 'omp', id, cwd: ctx.cwd, target, run, files, log, now: Date.now,
      async isFile(path) {
        try {
          return (await stat(path)).isFile()
        } catch (err) {
          if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return false
          throw err
        }
      },
      send: async text => {
        if (live(ctx)?.host !== host) return unavailable
        // An idle send can settle only after the entire run. Release the press when agent_start accepts it.
        const started = Promise.withResolvers<string | null>()
        waiting.add(started.resolve)
        try {
          const sent = pi.sendUserMessage(text, ctx.isIdle() ? undefined : { deliverAs: 'followUp' })
          return await Promise.race([Promise.resolve(sent).then(() => null), started.promise])
        } catch (err) {
          if (live(ctx)?.host === host && ctx.ui.getEditorText() === text) ctx.ui.setEditorText('')
          return String(err)
        } finally {
          waiting.delete(started.resolve)
        }
      },
    })
    let cancelTimer: (() => void) | undefined
    const stop = async () => {
      current = undefined
      cancelTimer?.()
      for (const finish of waiting) finish(unavailable)
      await host.stop()
    }
    current = { host, id, waiting, stop }
    try {
      await host.start()
      if (current?.host !== host) return
      const timer = ctx.setInterval(() => {
        if (live(ctx)?.host === host) return host.poll().catch(err => log(String(err)))
      }, 500)
      cancelTimer = () => ctx.clearTimer(timer)
    } catch (err) {
      if (current?.host === host) await stop()
      throw err
    }
  }

  pi.on('session_start', start)
  pi.on('session_switch', start)
  pi.on('session_branch', start)
  pi.on('session_clear', (_event, ctx) => live(ctx)?.host.clear())
  pi.on('session_shutdown', (_event, ctx) => {
    if (current?.id === ctx.sessionManager.getSessionId()) return current.stop()
  })
  pi.on('agent_start', (_event, ctx) => {
    const session = live(ctx)
    if (!session) return
    for (const finish of session.waiting) finish(null)
    return session.host.turn(true)
  })
  pi.on('agent_end', (event, ctx) => {
    if (event.willContinue && !event.awaitingAsyncWork) return
    return live(ctx)?.host.turn(false)
  })
  pi.on('message_end', ({ message }, ctx) => {
    const session = live(ctx)
    if (!session || message.role !== 'assistant' || message.stopReason === 'error' || message.stopReason === 'aborted') return
    const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    if (text) return session.host.track(text)
  })

  for (const { name, description, inputSchema } of agentTools(OMP)) {
    pi.registerTool({
      name, description, label: `Inbox ${name}`, parameters: inputSchema as never,
      loadMode: 'essential', approval: 'read',
      execute: async (_callId, args, _signal, _update, ctx) => {
        const session = live(ctx)
        const text = session ? await session.host.tool(name, args as Record<string, unknown>) : unavailable
        return { content: [{ type: 'text', text }] }
      },
    })
  }
  pi.registerCommand('inbox', {
    description: 'Open the current inbox in Herdr',
    handler: async (_args, ctx) => {
      const session = live(ctx)
      if (session) ctx.ui.notify(await session.host.open(), 'info')
    },
  })
}

export default function inbox(pi: ExtensionAPI): void {
  registerInbox(pi, process.env)
}
