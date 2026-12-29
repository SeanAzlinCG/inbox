import type { HerdrPressOutcome, Session } from '../types'
import type { Run } from '../core/domain/gh'
import { CLAUDE_CODE, OMP } from '../core/domain/model-text'
import { PRESS_LIFETIME_MS } from '../core/domain/preconditions'
import { isLimitInForce, linkedPrs, PRS_REFRESH_MS, tabPrs } from '../core/domain/pr-fetch'
import { prRefs } from '../core/domain/pr-refs'
import { TOOL_FIELDS } from '../core/domain/tool-schemas'
import { CLEARED_TOKENS, herdrReporter, herdrTokens, pressFolder, type HerdrTarget } from '../core/remote/herdr'
import { isPublishedHere, pressDrainer, publishSession, unpublishSession, type PressFiles, type PublishFiles } from '../core/remote/herdr-app'
import { herdrPanelOpener } from '../core/remote/herdr-open'
import { isLookFile, isPressFile, isPrsShownFile, isStatusShownFile } from '../core/remote/herdr-press-file'
import { startPress, wakeAfterSettle, type PressHost } from '../core/runtime/host-press'
import { githubRef, readGithub } from '../core/runtime/host-prs'
import { orderedKeys } from '../core/runtime/session-host'
import { pruned, recorded } from '../core/runtime/session-presses'
import { lookReportedOn } from '../core/runtime/session-status'
import type { AgentTool } from '../core/runtime/tools'
import { withCollapse } from '../core/view/collapse'
import { emptySession, sessionFile, upgradeSession } from '../core/view/session-files'
import { sessionView } from '../core/view/session-view'
import { SETTLED_MS } from '../core/view/timing'

export type Ports = {
  host: 'omp' | 'claude'
  id: string
  cwd: string
  target: Extract<HerdrTarget, { kind: 'terminal' }>
  files: PublishFiles & PressFiles
  run: Run
  isFile(path: string): Promise<boolean>
  send(text: string): Promise<string | null>
  log(text: string): void
  now(): number | Promise<number>
}

export type Host = {
  start(): Promise<void>
  clear(): Promise<void>
  stop(): Promise<void>
  poll(): Promise<void>
  open(): Promise<string>
  track(text: string): Promise<void>
  turn(running: boolean): Promise<void>
  tool(name: AgentTool, input: Record<string, unknown>): Promise<string>
}

export function createHost(ports: Ports): Host {
  const {id, target, files, run, now, log} = ports
  const home = target.appHome
  if (!home) throw Error('Herdr requires an absolute app home')
  const client = ports.host === 'omp' ? 'omp' : 'claude-code'
  const agent = client === 'omp' ? OMP : CLAUDE_CODE
  const statePath = `${home}/inbox/state/${client}/${sessionFile(id)}`
  const folder = pressFolder(home, id)
  const report = herdrReporter(log)
  const openPanel = herdrPanelOpener()
  const writes = orderedKeys()
  const owns = () => isPublishedHere(p => files.read(p), home, id, client, target.terminal)
  let active = false
  let session = emptySession()
  let lastRead = -Infinity
  let fetching: Promise<void> | undefined
  let polling: Promise<void> | undefined
  let sequence = 0
  const newId = () => `${(++sequence).toString(36)}-${Math.random().toString(36).slice(2)}`

  async function publish(s: Session, at: number) {
    await publishSession(files, home!, {
      host: client, agent: agent.agent, sessionId: id, terminal: target.terminal, herdrOnly: true,
      writtenAt: at, projectFolder: ports.cwd,
    }, s, log)
    const tokens = herdrTokens(s.ledger, s.stop, sessionView(s, at, SETTLED_MS), [])
    await report(run, async () => ({ target, tokens, session: id }))
  }

  // Serialize durable changes, not sends: the agent can start a turn before send() resolves.
  const update: PressHost<Session>['update'] = change => writes.run(id, async () => {
    if (!active || !(await owns())) throw Error('Inbox is no longer attached to this terminal')
    const changed = await change(session)
    if (changed === session) return session
    const at = await now()
    const next = pruned(changed, at)
    const temp = `${statePath}.${newId()}.tmp`
    try {
      await files.write(temp, JSON.stringify(next))
      await files.move(temp, statePath)
    } catch (err) {
      await files.remove(temp).catch(() => undefined)
      throw err
    }
    session = next
    await publish(next, at)
    return next
  })

  async function fetchUnlessLimited() {
    const failure = session.prViews.failure
    if (!isLimitInForce(failure?.kind === 'limit' ? failure : null, await now())) pressHost.fetchPrsInBackground()
  }

  function refresh() {
    return fetching ??= (async () => {
      const result = await readGithub(session, run, now)
      if (!result || !active) return
      await update(result)
      lastRead = await now()
    })().finally(() => { fetching = undefined })
  }
  const pressHost: PressHost<Session> = {
    now, read: async () => session, update, newId, settleWindowMs: SETTLED_MS,
    compareInBackground: false, comparePage: '',
    async deliver(_s, text) {
      if (!active || !(await owns())) return { state:'rejected', reason:'Terminal disconnected' }
      const reason = await ports.send(text)
      return reason === null ? { state:'accepted', queuedId:null, isInTurn:true } : { state:'rejected', reason }
    },
    // The Herdr pane performs local opens and copies and passes their outcomes with the press.
    perform: async (_s, effect) => `Use the Herdr pane to ${effect.kind}.`,
    refreshPrs: refresh,
    fetchPrsInBackground: () => { void refresh().catch(err => log(String(err))) },
  }

  const drain = pressDrainer(files, owns, async (_, file) => {
    if (!active || file.format !== 1) return null
    if (isPressFile(file)) {
      const {press, holds, result, pressedAt} = file
      const when = [...(file.when ?? []), {kind:'expires-at' as const, at:pressedAt + PRESS_LIFETIME_MS}]
      const started = await startPress(result ? {...pressHost, perform:async () => result.error} : pressHost,
        press, false, holds, undefined, when, pressedAt, result?.parts)
      const outcome = await started.finish()
      const lastHerdrPress: HerdrPressOutcome = outcome.note === 'stale' ? {id:file.id, outcome:'stale'}
        : outcome.error ? {id:file.id, outcome:'refused', why:outcome.error} : {id:file.id, outcome:'applied'}
      await update(s => ({...s, lastHerdrPress}))
    } else if (isLookFile(file)) {
      await update(s => lookReportedOn(s, file.look))
    } else if (isPrsShownFile(file)) {
      const at = await now()
      if (at - lastRead >= PRS_REFRESH_MS) await fetchUnlessLimited()
    } else if (!isStatusShownFile(file)) {
      const {row, isCollapsed, at} = file.collapse
      await update(s => withCollapse(s, row, isCollapsed, at))
    }
    return {waiting:null}
  }, log)

  async function poll() {
    if (!active) return
    return polling ??= (async () => {
      await drain(folder, id, 'poll')
      if (active) await wakeAfterSettle(pressHost, session)
    })().finally(() => { polling = undefined })
  }

  async function start() {
    if (await ports.isFile(statePath)) session = upgradeSession(JSON.parse(await files.read(statePath)))
    session = {...session, toolFields:TOOL_FIELDS, presence:{...session.presence, isTurnRunning:false, turnStartedAt:null}}
    await publish(session, await now())
    active = true
  }

  async function stop() {
    active = false
    await writes.run(id, async () => {
      if (await owns()) await unpublishSession(files, home!, id)
      await report(run, async () => ({target, tokens:CLEARED_TOKENS, session:null}), undefined, true)
    })
  }

  async function track(text: string) {
    const refs = prRefs(text).filter(githubRef)
    if (!refs.length) return
    let isLinked = false
    await update(s => {
      const fresh = refs.filter(ref => !s.ledger.prs.includes(ref))
      if (!fresh.length) return s
      lastRead = -Infinity
      isLinked = true
      return {...s, ledger:{...s.ledger, prs:linkedPrs(s.ledger.prs, fresh)}}
    })
    if (isLinked) await fetchUnlessLimited()
  }

  async function tool(name: AgentTool, input: Record<string,unknown>) {
    let answer = ''
    await update(async s => {
      const r = recorded(agent, s, name, input, await now(), TOOL_FIELDS, null)
      if (!tabPrs(r.state.ledger).every(githubRef)) {
        answer = 'Only GitHub pull requests are supported.'
        return s
      }
      answer = r.result
      if (name === 'order_prs') lastRead = -Infinity
      return r.state
    })
    return answer
  }

  async function turn(running: boolean) {
    await update(async s => {
      const p = s.presence
      if (running === p.isTurnRunning) return s
      const at = await now()
      const presence = running
        ? {...p, isTurnRunning:true, turnStartedAt:at, turnsStarted:p.turnsStarted+1}
        : {...p, isTurnRunning:false, turnStartedAt:null, turnsApplied:p.turnsStarted, lastReplyAt:at}
      const ledger = running ? {...s.ledger, turn:s.ledger.turn + 1} : s.ledger
      return {...s, presence, ledger, sent:s.sent.filter(x => x.phase !== 'accepted')}
    })
  }

  async function clear() {
    await update(() => ({...emptySession(), toolFields:TOOL_FIELDS}))
    lastRead = -Infinity
  }

  return { start, stop, clear, poll, track, tool, turn, open: async () => (await openPanel(ports, target)).text }
}
