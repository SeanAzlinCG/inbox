import { GH_TIMEOUT_MS, TIMED_OUT_CODE, UNSTARTABLE_CODE, type Run } from '../domain/gh'
import { splitLinked, tabPrs } from '../domain/pr-fetch'
import { asksForSignIn, prsQuery, readPrNode, readPrsAnswer, runFailureOf } from '../domain/pr-query'
import { prRefs } from '../domain/pr-refs'
import type { Effect } from '../view/press-reducer'
import { withFetchedPrs } from './session-presses'
import type { Session, PrViews } from '../../types'

export function opensTrackedPr(s: Pick<Session, 'ledger' | 'prViews'>, effects: Effect[]): boolean {
  const tracked = new Set(tabPrs(s.ledger).map(ref => ref.toLowerCase()))
  return effects.some(e => e.kind === 'open' && prRefs(e.target).some(ref => tracked.has(ref.toLowerCase())))
}

// Validate again at the process boundary, including orders and restored session data.
export const githubRef = (ref: string) => /^[\w.-]+\/[\w.-]+#[1-9]\d{0,9}$/.test(ref)

/** The only forge call. No remote discovery, branch lookup, arbitrary host, mutation or CI retry. */
export async function readGithub(s: Session, run: Run, now: () => number | Promise<number>) {
  const refs = splitLinked(s.prViews, s.ledger).tracked.filter(githubRef)
  if (!refs.length) return null
  const result = await run(['gh', 'api', '--hostname', 'github.com', 'graphql', '-f', `query=${prsQuery(refs)}`], {
    cwd: '/', timeoutMs: GH_TIMEOUT_MS,
    env: { GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_PROMPT_DISABLED: '1' },
  })
  const fetchedAt = await now()
  const response = { ...result, exitCode: result.code }
  const failure = runFailureOf(response, TIMED_OUT_CODE, fetchedAt)
  const answer = failure ? null : readPrsAnswer(result.stdout, refs)
  const views: PrViews['views'] = {}
  const unread: Record<string, string> = {}
  if (answer) {
    for (const ref of refs) {
      const {node, error, threadsError} = answer.prs[ref]!
      const previous = s.prViews.views[ref]
      if (node) {
        const view = readPrNode(ref, node, answer.viewer, previous, threadsError)
        views[ref] = { ...view, fetchedAt, wasSeenOpen: view.state === 'OPEN' || previous?.wasSeenOpen === true }
      }
      else if (previous) views[ref] = { ...previous, error, fetchedAt }
      else unread[ref] = error ?? 'GitHub did not return this PR'
    }
  }
  return (current: Session) => {
    const next = withFetchedPrs(current, views, null, asksForSignIn(response), fetchedAt, failure, unread)
    if (result.code === UNSTARTABLE_CODE) next.prViews.isGhMissing = true
    return next
  }
}
