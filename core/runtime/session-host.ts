import type { Session } from '../../types'
import type { Effect } from '../view/press-reducer'
import type { AnswerMessage } from '../domain/press-messages'
import type { SendOutcome } from './session-presses'
import type { CommandStore } from './remote-command-state'
export function orderedKeys(): { run<T>(key: string, fn: () => Promise<T>): Promise<T> } {
  const tails = new Map<string, Promise<unknown>>()

  return {
    run: (key, fn) => {
      const result = (tails.get(key) ?? Promise.resolve()).then(fn)
      const tail = result.catch(() => undefined)
      tails.set(key, tail)
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key)
      })

      return result
    },
  }
}

/** Session I/O for a press. No model or general command runner is exposed here. */
export type SessionHost<S extends Session> = {
  now(): number | Promise<number>
  read(): Promise<S>
  readDurable?(): Promise<S>
  /** The session's command log. A host without one runs no remote command. */
  commands?: CommandStore
  /** Changes the session under its lock. An external effect, such as a delivery, runs outside a change. */
  update(change: (s: S) => S | Promise<S>): Promise<S>
  /** Sends a message to the agent as if the person typed it. Runs outside a change, so it may change the session itself. */
  deliver(s: S, text: string, deliveryId: string): Promise<SendOutcome>
  /** True when `deliver` returns only once the message runs, which can be a whole turn later. Until then its press reads Queued. */
  isDeliveryHeldUntilRun?: boolean
  /** Throws when `deliver` could not start. Run before a sent record is saved, so a message that cannot go leaves no record. */
  prepare?(s: S): Promise<void>
  /** Opens a link or path, copies text, or scrolls the conversation to a row. Returns why it could not, or null. */
  perform(s: S, effect: Extract<Effect, { kind: 'open' | 'copy' | 'scroll' }>): Promise<string | null>
  /**
   * Fetches the session's PRs as a press asks, and resolves once that fetch ends. A failed fetch resolves too: the
   * session's `prViews` then says why, which the press's result reads.
   */
  refreshPrs(): Promise<void>
  /**
   * Starts a fetch of the session's PRs and returns at once. It runs once any fetch running for the session ends, and
   * fetches as a poll does: a limit error stops it until the limit resets.
   */
  fetchPrsInBackground(): void
  refreshPrsIfDue?(): Promise<void>
  /** Asks Herdr what the session's delegates do, at most each `HERDR_CHECK_MS`, as while a look shows the Status. */
  checkDelegatesIfDue?(): Promise<void>
  /** How long a closed row stays settled before the agent is told about it. */
  settleWindowMs: number
  /** A new id for a delivery. */
  newId(): string
  /** The message an answer press sends, when the agent reads answers in its own form. */
  answerMessage?: AnswerMessage
  /** The absolute path of the page template for a comparison, in the host's own folder. */
  comparePage: string
  /** Whether a background subagent's report reaches the chat, from the host's `compare-in-background` support. */
  compareInBackground: boolean
  /** Whether a remote Inbox client can send a Resume press for a stopped turn on this host. */
  supportsResume?: boolean
}

