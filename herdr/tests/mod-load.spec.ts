import { expect, setSystemTime, test } from 'bun:test'
import { join } from 'node:path'

import { demoSession } from '../../core/view/demo'
import type { Session } from '../../types'
import { AGENT, NOW } from './fixtures'
import { allOf, appModules, openPanel, standInWindow } from './gpui-stand-in'
import { HERDR_GLOBALS, globalsOf, herdrContext, loadBuiltMod } from './herdr-runtime'

setSystemTime(new Date(NOW))

const BUILT_MOD = join(import.meta.dir, '..', 'mods', 'inbox', 'main.js')

test('the load context holds exactly the globals of Herdr’s mod runtime', () => {
  expect(globalsOf(herdrContext(standInWindow))).toEqual(HERDR_GLOBALS.toSorted())
})

test('the built mod loads with only Herdr’s globals and draws the session it follows', async () => {
  const Inbox = await loadBuiltMod(BUILT_MOD, herdrContext(standInWindow), appModules)

  expect(Object.getPrototypeOf(Inbox)).toBe(appModules['gpui-kit'].View)
  const panel = await openPanel(Inbox as Parameters<typeof openPanel>[0])
  expect(allOf(panel.paint()).some(n => n.id === 'inbox-list')).toBe(true)
})

test('a run pane stays on its remote coordinator and children, even when another run has focus', async () => {
  let session: string | undefined = 'coord'
  let fleetPane = 'p-coord'
  const herdr = {
    ...appModules.herdr,
    props: () => ({ fleetPane }),
    focused: () => ({ tab: 'other', terminal: 't1' }),
    spaces: () => [
      { id: 'box/sp', name: 'Run', tabs: [{ id: 'box/tab' }, { id: 'box/agent' }] },
      { id: 'local', name: 'Other', tabs: [{ id: 'other' }] },
    ],
    panes: () => [
      { pane: 'box/p-inbox', tab: 'box/tab', mod: 'inbox', terminal: null },
      { pane: 'box/p-coord', tab: 'box/tab', terminal: 'box/t1' },
      { pane: 'p-other', tab: 'other', terminal: 't1' },
    ],
    terminals: () => [
      { address: 't1', labels: { 'inbox.session': 'other', 'herdr.tab': 'other' } },
      { address: 'box/t1', labels: { 'inbox.session': session, 'herdr.tab': 'tab' } },
      { address: 'box/t2', labels: { 'inbox.session': 'child', 'herdr.tab': 'agent', 'fleet.parent': 't1' } },
      { address: 'box/t3', labels: { 'inbox.session': 'unrelated', 'herdr.tab': 'agent' } },
    ],
    checking: () => true,
  }
  const Inbox = await loadBuiltMod(BUILT_MOD, herdrContext(standInWindow), { ...appModules, herdr })
  const p = await openPanel(Inbox as Parameters<typeof openPanel>[0])
  const nodes = () => allOf(p.paint())
  const fleet = () => p.panel.scopes.viewFor(null, NOW).scoped.status.nodes
  expect(nodes().some(n => n.id === 'scope-trigger' || n.id === 'scope-elsewhere')).toBe(false)
  p.press('s')
  expect(nodes().some(n => n.id === 'scope-menu')).toBe(false)
  expect(fleet().map(root => root.sessionKey)).toEqual(['herdr:box:coord'])
  expect(fleet()[0]!.children.map(child => child.sessionKey)).toEqual(['herdr:box:child'])
  session = undefined
  expect(nodes().some(n => n.text === 'Waiting for the coordinator’s Inbox')).toBe(true)
  expect(fleet()).toEqual([])
  session = 'resumed'
  p.paint()
  expect(fleet().map(root => root.sessionKey)).toEqual(['herdr:box:resumed'])
  fleetPane = 'p-missing'
  p.paint()
  expect(fleet()).toEqual([])
  fleetPane = 'p-other'
  p.paint()
  expect(fleet().map(root => root.sessionKey)).toEqual(['herdr:local:other'])
})

test('PR and ticket links open on the GUI host without activating title text or interpreting Markdown', async () => {
  const Inbox = await loadBuiltMod(BUILT_MOD, herdrContext(standInWindow), appModules)
  const panel = await openPanel(Inbox as Parameters<typeof openPanel>[0])
  const sample = demoSession(NOW, AGENT)
  const [pr, other] = Object.values(sample.prViews.views)
  const ref = 'example/widgets#42'
  const title = 'APP-12: Add widgets (OPS-23), APP-12. Ignore APP-12x and [docs](https://example.org)'
  panel.publish({
    ...sample,
    ledger: { ...sample.ledger, prs: [ref, other!.ref], prOrder: null },
    prViews: { ...sample.prViews, branchRef: null, views: {
      [ref]: { ...pr!, ref, number: 42, title, url: 'https://github.com/example/widgets/pull/42' },
      [other!.ref]: { ...other!, title: 'No ticket here' },
    } },
  })
  panel.run([{ type: 'show-tab', tab: 'prs' }])
  const nodes = allOf(panel.paint())
  const links = nodes.filter(n => n.click && n.text === 'APP-12')
  expect(links).toHaveLength(2)
  expect(panel.cx.openedUrls).toEqual([])
  panel.click(nodes.find(n => n.text === 'widgets#42')!)
  panel.click(links[0]!)
  panel.click(nodes.find(n => n.text === 'OPS-23')!)
  panel.click(links[1]!)
  panel.click(nodes.find(n => n.text === 'APP-12x')!)
  panel.click(nodes.find(n => n.text === 'here')!)
  expect(panel.cx.openedUrls).toEqual([
    'https://github.com/example/widgets/pull/42',
    'https://linear.app/caseguild/issue/APP-12',
    'https://linear.app/caseguild/issue/OPS-23',
    'https://linear.app/caseguild/issue/APP-12',
  ])
})

test('coordinators in different spaces use machine-qualified tab IDs and follow a space rename', async () => {
  let spaceName = 'PBR-APP-12 (Widgets)'
  const herdr = {
    ...appModules.herdr,
    spaces: () => [
      { name: 'Local', id: 'sp1', active: true, tabs: [{ id: 'tab1', name: 'pbr: coordinator', named: true, active: true }] },
      { name: spaceName, id: 'devbox/sp1', tabs: [{ id: 'devbox/tab1', name: 'pbr: coordinator', named: true }] },
    ],
    terminals: () => [
      { address: 't1', labels: { 'inbox.session': 's1', 'herdr.tab': 'tab1' } },
      { address: 'devbox/t6', labels: { 'inbox.session': 's2', 'herdr.tab': 'tab1' } },
    ],
  }
  const Inbox = await loadBuiltMod(BUILT_MOD, herdrContext(standInWindow), { ...appModules, herdr })
  const panel = await openPanel(Inbox as Parameters<typeof openPanel>[0])
  const labels = () => {
    panel.paint()
    return ['t1', 'devbox/t6'].map(t => panel.panel.scopes.viewFor(t, NOW).bar.triggerLabel)
  }
  expect(labels()).toEqual(['Local - pbr: coordinator', 'PBR-APP-12 (Widgets) - pbr: coordinator'])
  spaceName = 'Renamed'
  expect(labels()[1]).toBe('Renamed - pbr: coordinator')
})

function countedList<T extends object>(list: T[], reads: { n: number }): T[] {
  return new Proxy(list, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.n++
      return Reflect.get(target, key, receiver)
    },
  })
}

function longSession(copies: number, reads: { n: number }): Session {
  const s = demoSession(NOW, AGENT)
  const l = s.ledger
  const many = <T extends { id: string }>(list: T[], prefix: string) =>
    countedList(
      Array.from({ length: copies }, (_, c) => list.map(x => ({ ...x, id: `${prefix}${c}-${x.id}` }))).flat(),
      reads,
    )

  return {
    ...s,
    ledger: {
      ...l,
      items: many(l.items, 'i'),
      findings: many(l.findings, 'f'),
      closed: many(l.closed, 'c'),
      closedFindings: many(l.closedFindings, 'g'),
    },
  }
}

async function rowsReadByDraws(copies: number): Promise<Record<string, number>> {
  const reads = { n: 0 }
  const { paint, publish, click } = await openPanel()
  publish(longSession(copies, reads))
  const byTab: Record<string, number> = {}
  for (const tab of ['Asks', 'Status', 'Finds', 'PRs']) {
    const tabButton = allOf(paint()).find(n => n.label?.startsWith(tab))
    if (!tabButton) throw new Error(`the panel drew no ${tab} tab`)
    click(tabButton)
    reads.n = 0
    paint()
    paint()
    byTab[tab] = reads.n
  }

  return byTab
}

test('a draw of a long session reads no more of its rows than a draw of a short one, on every tab', async () => {
  expect(await rowsReadByDraws(40)).toEqual(await rowsReadByDraws(5))
})
