import type { Ledger, PrFetchFailure, PrViews, Session } from '../../types'
import { GH_TIMEOUT_MS } from './gh'
import type { SessionPrs } from './help-steps'
import { cliName, type Forge, forgeName, prNumberText } from './forge'
import { isKeptPr } from './prs'
import { parseRef } from './pr-refs'
import { clockTime } from './text'

export const MAX_PRS = 12

/** The most PRs an agent's order can rank. They are tracked beyond `MAX_PRS`. */
export const MAX_ORDERED_PRS = 30

/** How long a view read by any session of the host stands in for a fresh read, in a fetch no press asked for. */
export const PR_SHARED_MS = 120_000

/** How old the PRs may get while the PRs tab is shown. */
export const PRS_REFRESH_MS = 120_000
/** How often a host asks `isPrFetchDue`. Far under `PRS_REFRESH_MS`, since that counts from when the last fetch ended, after the tick that started it. */
export const PR_POLL_MS = 15_000

/** How long a fetch waits after a limit error whose reset time GitHub did not give. */
export const LIMIT_RETRY_MS = 5 * 60_000

/** The ledger's PR links, and the agent's order of them. */
export type PrLinks = Pick<Ledger, 'prs' | 'prOrder'>

export function linkedPrs(prs: string[], refs: string[]): string[] {
  return [...prs.filter(r => !refs.includes(r)), ...refs]
}

/** The PRs on the tab: those the session linked, then those the agent's order ranks that the person did not dismiss. */
export function tabPrs(links: PrLinks): string[] {
  const order = links.prOrder
  const ranked = (order?.refs ?? []).filter(ref => !links.prs.includes(ref) && !order?.dismissed.includes(ref))

  return [...links.prs, ...ranked]
}

/**
 * The PRs an item's steps name: those on the tab and the branch's PR. A PR named by its number alone is looked up among
 * them, then in the session's repository: the branch PR's, which gh read, else its folder's GitHub remote.
 */
export function sessionPrs(s: Pick<Session, 'ledger' | 'prViews' | 'place'>): SessionPrs {
  const { branchRef, views } = s.prViews
  const linked = tabPrs(s.ledger)
  const refs = branchRef ? [...linked, branchRef] : linked

  return {
    tracked: refs.map(ref => ({ ref, url: views[ref]?.url ?? null })),
    repo: branchRef ? parseRef(branchRef).repo : (s.place?.repo ?? null),
  }
}

/**
 * A linked PR the tab leaves out for good, by `isKeptPr`: its view says someone else wrote it, or that it was merged
 * or closed before a fetch found it open. A fetch skips it, and a task naming it keeps its Open PR step.
 */
export function isLeftOut(prState: Pick<PrViews, 'views'>, ref: string): boolean {
  const view = prState.views[ref]

  return view !== undefined && !isKeptPr(view)
}

/**
 * The PRs on the tab it tracks, by `tabPrs`: those the agent's order ranks, and the newest `MAX_PRS` of the rest.
 * `older` names the rest, which the tab does not show.
 */
export function splitLinked(prState: Pick<PrViews, 'views'>, links: PrLinks): { tracked: string[]; older: string[] } {
  const ranked = new Set(links.prOrder?.refs ?? [])
  const shown = tabPrs(links).filter(ref => !isLeftOut(prState, ref))
  const unranked = shown.filter(ref => !ranked.has(ref))
  const older = unranked.slice(0, Math.max(0, unranked.length - MAX_PRS))

  return { tracked: shown.filter(ref => !older.includes(ref)), older }
}

export function olderPrsText(prState: PrViews, links: PrLinks): string | null {
  const { older } = splitLinked(prState, links)
  if (older.length === 0) return null
  const numbers = older.map(ref => prNumberText(ref)).reverse()

  return `${older.length} older ${older.length === 1 ? 'PR' : 'PRs'} not shown: ${numbers.join(', ')}`
}

/** Whether the limit failure still stops fetches at `now`: until it resets, or `LIMIT_RETRY_MS` when GitHub gave no reset. */
export function isLimitInForce(limit: Extract<PrFetchFailure, { kind: 'limit' }> | null, now: number): boolean {
  if (!limit) return false

  return now < (limit.resetsAt ?? limit.at + LIMIT_RETRY_MS)
}

/** A fetch failure in a few words, as the Refresh press's result gives it: "GitHub's limit resets at 4:46 PM". */
export function fetchFailureWords(f: PrFetchFailure): string {
  const forge = forgeName(f.forge ?? 'github')
  switch (f.kind) {
    case 'limit':
      return f.resetsAt === null ? `${forge}'s limit is used up` : `${forge}'s limit resets at ${clockTime(f.resetsAt)}`
    case 'unreachable':
      return `could not reach ${forge}`
    case 'timed-out':
      return timedOutText(f.forge ?? 'github')
    case 'error':
      return f.text
  }
}

/** What a gh or glab run still running at its timeout says. */
export function timedOutText(forge: Forge): string {
  return `${cliName(forge)} did not answer within ${GH_TIMEOUT_MS / 1000} seconds`
}

export const GH_TIMED_OUT_TEXT = timedOutText('github')
