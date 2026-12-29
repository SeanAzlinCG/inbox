import { expect, test } from 'bun:test'
import { createHost, type Ports } from '../session'
import { herdrTarget, pressFolder, publishedSessionPath } from '../../core/remote/herdr'
import { readSession } from '../../core/remote/herdr-read'
import { sessionSummaryOf } from '../../core/remote/summary'
import { sessionView } from '../../core/view/session-view'
import { pressFileText } from '../../core/remote/herdr-press-write'
import { NO_HOLDS, SETTLED_MS } from '../../core/view/timing'

const home = '/app'
const task = { kind: 'task', ask: 'Please sign in to the staging site' }
function fixture(client: Ports['host'] = 'omp') {
  const data = new Map<string,string>()
  const sent: string[] = [], calls: string[][] = []
  let time = 1800000000000
  const target = herdrTarget({ HC_TERMINAL_ID:'term1', HERDR_APP_HOME:home })
  if (target?.kind !== 'terminal') throw Error('not a terminal')
  const ports: Ports = {
    host: client, id: 'session1', target, cwd: '/repo', now: () => time,
    isFile: async p => data.has(p), log: () => {},
    files: {
      async write(p,t) { data.set(p,t) }, async remove(p) { data.delete(p) },
      async removeFolder(p) { for (const k of data.keys()) if (k.startsWith(p+'/')) data.delete(k) },
      async move(a,b) { data.set(b, await this.read(a)); data.delete(a) },
      async list(p) { return [...data.keys()].filter(k => k.startsWith(p+'/')).map(k => k.slice(p.length+1)) },
      async read(p) { if (!data.has(p)) throw Error('missing'); return data.get(p)! },
    },
    async send(text) { sent.push(text); return null },
    async run(args) {
      calls.push(args)
      const result = { data: { viewer: {login:'me'}, r0: { p0: {number:17, title:'Preview', url:'https://github.com/example/repo/pull/17'} } } }
      return {code:0, stdout:JSON.stringify(result), stderr:''}
    },
  }
  const host = createHost(ports)
  function screen() {
    const s = readSession(data.get(publishedSessionPath(home,ports.id)) ?? null)
    if (s.is !== 'read') throw Error(s.is)
    return s
  }
  function summary() {
    const { session, envelope } = screen()
    return sessionSummaryOf({
      sessionKey: 'herdr:devbox:session1', sessionId: ports.id, provider: 'herdr',
      client, host: 'devbox', name: 'Widgets - coordinator', project: null,
      agent: envelope.agent, writtenAt: time, session, view: sessionView(session, time, SETTLED_MS),
    })
  }
  async function press(p: Parameters<typeof pressFileText>[2], at = time) {
    data.set(pressFolder(home,ports.id)+'/press.json', pressFileText('press',at,p,NO_HOLDS))
    await host.poll()
  }
  return {host, ports, sent, calls, screen, summary, press, tick() { time += SETTLED_MS + 1 }}
}

test('Herdr press reaches only its owner after Undo expires; replay and stale files do not resend', async () => {
  const {host,ports,screen,sent,press,tick} = fixture()
  await host.start()
  await host.turn(true)
  await host.tool('record',task)
  expect(screen().session.presence.isTurnRunning).toBe(true)
  await host.turn(false)
  const id = screen().session.ledger.items[0]!.id
  await press({action:'done',id},100)
  expect(screen().session.ledger.items[0]?.id).toBe(id)
  await press({action:'done',id})
  expect(sent).toEqual([])
  tick(); await host.poll(); await host.poll()
  expect(sent).toEqual([`Done: ${task.ask}`])
  await host.stop()
  expect(() => screen()).toThrow('missing')
  const restored = createHost(ports)
  await restored.start()
  expect(screen().session.ledger.closed[0]?.id).toBe(id)
  await restored.poll()
  expect(sent).toHaveLength(1)
  await restored.stop()
  const other = createHost({...ports,host:'claude'})
  await other.start()
  expect(screen().session.ledger.closed).toEqual([])
  await other.stop()
})

for (const client of ['claude', 'omp'] as const) {
  test(`${client}: review risks reach Finds once and stay there until resolved`, async () => {
    const { host, summary } = fixture(client)
    await host.start()
    await host.turn(true)
    const important = {
      kind: 'finding', finding_kind: 'issue', title: 'Important: imports overwrite existing labels',
      detail: 'The import does not check for local edits. Compare versions before writing.', path: 'import.ts',
    }
    const minor = {
      kind: 'finding', finding_kind: 'issue', title: 'Minor: an empty export looks successful',
      detail: 'The export can omit all rows without warning. Show a count.',
    }
    await host.tool('record', important)
    await host.tool('record', minor)
    await host.turn(false)
    await host.turn(true)
    await host.tool('record', important)
    const open = summary()
    expect(open.findings.map(f => f.title).sort()).toEqual([important.title, minor.title])
    expect(open.asks).toEqual([])
    const id = open.findings.find(f => f.title === important.title)!.id
    await host.tool('close', { id, reason: 'Verified version check' })
    expect(summary().findings.map(f => f.title)).toEqual([minor.title])
    await host.stop()
  })
}

const prefix = 'a'.repeat(418)
for (const [name, detail, preview] of [
  ['keeps 420 visible characters after folding whitespace', `${prefix}\n  e\u0301`, `${prefix} e\u0301`],
  ['cuts 421 characters without splitting a grapheme', `${prefix}e\u0301xy`, `${prefix}e\u0301…`],
  ['leaves the full 600-character record intact', 'b'.repeat(600), `${'b'.repeat(419)}…`],
] as const) {
  test(`Finds preview ${name}`, async () => {
    const { host, screen, summary } = fixture()
    await host.start()
    await host.tool('record', { kind: 'finding', title: 'Import drops local edits', detail })
    expect(summary().findings[0]?.detail).toBe(preview)
    expect(screen().session.ledger.findings[0]?.detail).toBe(detail)
    await host.stop()
  })
}

test('Only GitHub PR references reach gh, never a retry, merge, model or GitLab request', async () => {
  const {host,screen,calls,sent,press} = fixture()
  await host.start()
  await host.track('https://host.invalid/a/b/-/merge_requests/2')
  await host.track('no links')
  expect(calls.every(a => a[0] === 'hc')).toBe(true)
  await host.track('https://github.com/example/repo/pull/17')
  await press({action:'pr-refresh'})
  const ref = 'example/repo#17'
  expect(screen().session.prViews.views[ref]?.title).toBe('Preview')
  for (const p of [{action:'check-rerun',ref,check:'build'}, {action:'pr-merge',ref}] as const) {
    await press(p)
    expect(screen().lastPress?.outcome).toBe('refused')
  }
  expect(sent).toEqual([])
  for (const cmd of calls.filter(a => a[0] !== 'hc')) {
    expect(cmd.slice(0,-1)).toEqual(['gh','api','--hostname','github.com','graphql','-f'])
    expect(cmd.at(-1)).toStartWith('query=query {')
    expect(cmd.at(-1)).not.toContain('mutation')
  }
  await host.stop()
})

test('A detached terminal cannot consume presses or erase the successor’s publication', async () => {
  const {host,ports,press,screen,sent} = fixture()
  await host.start()
  await host.tool('record',task)
  const next = createHost({...ports,target:{...ports.target,terminal:'term2'}})
  await next.start()
  await press({action:'done',id:screen().session.ledger.items[0]!.id})
  await host.stop()
  expect(screen().envelope.terminal).toBe('term2')
  expect(screen().session.ledger.items).toHaveLength(1)
  expect(sent).toEqual([])
  await next.stop()
})

test('A newly linked PR is read at once, without a press or the PRs tab, and keeps when it last changed', async () => {
  const {ports,screen,summary} = fixture('claude')
  const calls: string[][] = []
  const host = createHost({...ports, async run(args) {
    calls.push(args)
    const node = {number:17, title:'Preview', url:'https://github.com/example/repo/pull/17', state:'OPEN',
      author:{login:'me'}, updatedAt:'2026-12-29T18:37:00Z'}
    return {code:0, stdout:JSON.stringify({data:{viewer:{login:'me'}, r0:{p0:node}}}), stderr:''}
  }})
  await host.start()
  await host.track('Opened https://github.com/example/repo/pull/17')
  const ref = 'example/repo#17'
  for (let i = 0; i < 50 && !screen().session.prViews.views[ref]; i++) await Bun.sleep(1)
  const gh = () => calls.filter(a => a[0] === 'gh')
  expect(gh()).toHaveLength(1)
  expect(screen().session.prViews.views[ref]?.updatedAt).toBe(Date.parse('2026-12-29T18:37:00Z'))
  expect(summary().prs.map(p => [p.ref, p.changedAt])).toEqual([[ref, Date.parse('2026-12-29T18:37:00Z')]])
  await host.track('Still https://github.com/example/repo/pull/17')
  await Bun.sleep(5)
  expect(gh()).toHaveLength(1)
  await host.stop()
})
