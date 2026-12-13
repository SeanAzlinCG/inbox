import type { Session } from '../../types'
import type { ClientId } from '../domain/client-features'
import { pressFolder, publishedSessionPath } from './herdr'
import { herdrEnvelope } from './herdr-envelope'
import type { EnvelopeSource } from './herdr-envelope'
import { fileTime, isPressFile, pressFile } from './herdr-press-file'
import type { HerdrFile } from './herdr-press-file'
import { rowsInPlace } from '../runtime/session-presses'
import { clipLabel } from '../domain/text'
type PressFound = 'start' | 'poll' | 'wake'

/**
 * The file calls a host publishes with. `move` replaces `to` in one step, so the Herdr look never reads half a file.
 * `remove` and `removeFolder` resolve when there was nothing to remove.
 */
export type PublishFiles = {
  write: (path: string, text: string) => Promise<void>
  move: (from: string, to: string) => Promise<void>
  remove: (path: string) => Promise<void>
  removeFolder: (path: string) => Promise<void>
}

/**
 * The file calls a host reads presses with. `list` gives a folder's file names, and rejects for a missing folder. `move`
 * rejects when `from` is gone, as when another process took the file first.
 */
export type PressFiles = Pick<PublishFiles, 'move' | 'remove'> & {
  list: (folder: string) => Promise<readonly string[]>
  read: (path: string) => Promise<string>
}

/** The largest press file a host reads. The look's press files are well under 1 KiB. */
const PRESS_FILE_LIMIT_BYTES = 64 * 1024

/** Why a host does not read the file `stat` describes as a press, or null when it may. */
export function pressFileProblem(info: { isFile(): boolean; size: number }): string | null {
  if (!info.isFile()) return 'not a file'

  return info.size > PRESS_FILE_LIMIT_BYTES ? `over ${PRESS_FILE_LIMIT_BYTES} bytes` : null
}

/** Whether the session's published file names `host` and `terminal`. False when it is missing or not JSON. */
export async function isPublishedHere(
  read: (path: string) => Promise<string>,
  appHome: string,
  sessionId: string,
  host: ClientId,
  terminal: string,
): Promise<boolean> {
  try {
    const envelope = JSON.parse(await read(publishedSessionPath(appHome, sessionId))) as {
      host?: unknown
      terminal?: unknown
    } | null

    return envelope?.host === host && envelope.terminal === terminal
  } catch {
    return false
  }
}

/** The most a published file may hold, since Herdr's `readTextFile` reads at most 1 MiB. */
export const PUBLISH_LIMIT_BYTES = 1024 * 1024

function utf8Bytes(text: string): number {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }

  return bytes
}

const isOverLimit = (text: string) => text.length * 3 > PUBLISH_LIMIT_BYTES && utf8Bytes(text) > PUBLISH_LIMIT_BYTES

/**
 * `s` without the closed items and findings that no row draws in place, which the look folds under its closed count.
 * The rows a remote viewer holds stay.
 */
function withoutFoldedClosed(s: Session, now: number, viewers: EnvelopeSource['viewers']): Session {
  const inPlace = rowsInPlace(s, now, viewers)
  const { closed, closedFindings } = s.ledger

  return {
    ...s,
    ledger: {
      ...s.ledger,
      closed: closed.filter(c => inPlace.has(c.id)),
      closedFindings: closedFindings.filter(f => inPlace.has(f.id)),
    },
  }
}

/**
 * The text of the session's envelope. Over `PUBLISH_LIMIT_BYTES`, it leaves out the folded closed items, as `trimmed`.
 * When that is still over, the text goes out whole and `log` says so, since open items are never left out.
 */
export function publishedText(source: EnvelopeSource, session: Session, log: (text: string) => void): string {
  const text = JSON.stringify(herdrEnvelope(source, session))
  if (!isOverLimit(text)) return text
  const trimmed = JSON.stringify(
    herdrEnvelope(source, withoutFoldedClosed(session, source.writtenAt, source.viewers), true),
  )
  if (isOverLimit(trimmed))
    log(`Herdr publish is over ${PUBLISH_LIMIT_BYTES} bytes after trimming, so the look cannot read it`)

  return trimmed
}

/**
 * Writes the session's envelope beside its file, then moves it over the file. A temporary name never ends in `.json`.
 * A failed write or move removes the temporary file and rejects.
 */
export async function publishSession(
  files: PublishFiles,
  appHome: string,
  source: EnvelopeSource,
  session: Session,
  log: (text: string) => void,
): Promise<void> {
  const path = publishedSessionPath(appHome, source.sessionId)
  const temporary = `${path}.${source.writtenAt}-${Math.random().toString(36).slice(2)}.tmp`
  try {
    await files.write(temporary, publishedText(source, session, log))
    await files.move(temporary, path)
  } catch (err) {
    await files.remove(temporary).catch(() => undefined)
    throw err
  }
}

/**
 * Publishes the session when there is an app home, and resolves whether its file now holds it. A host labels its
 * terminal with the session only then, so the labels never name a file that was not written. A failure goes to `log`.
 */
export function publishedSession(
  files: PublishFiles,
  appHome: string | null,
  source: EnvelopeSource,
  session: Session,
  log: (text: string) => void,
): Promise<boolean> {
  if (!appHome) return Promise.resolve(false)

  return publishSession(files, appHome, source, session, log).then(
    () => true,
    (err: unknown) => {
      log(`Herdr publish failed: ${err instanceof Error ? err.message : String(err)}`)
      return false
    },
  )
}

/**
 * Removes the session's published file and its press folder, as when the session ends or the host moves to another.
 * No host applies a press for that session after this.
 */
export async function unpublishSession(
  files: Pick<PublishFiles, 'remove' | 'removeFolder'>,
  appHome: string,
  sessionId: string,
): Promise<void> {
  await Promise.all([
    files.remove(publishedSessionPath(appHome, sessionId)),
    files.removeFolder(pressFolder(appHome, sessionId)),
  ])
}

/**
 * A file a host applied. `waiting` runs what waits for the agent's turn to end: a press's message the host holds until
 * then, and the opens and copies after it. Null when the file is done. `retries` counts the times the host ran a
 * session write's change again, as the mod does when another write landed first.
 */
export type StartedFile = { waiting: (() => Promise<unknown>) | null; retries?: number }

const DONE: StartedFile = { waiting: null }

/**
 * Applies one press file for `sessionId`: a press, or a look at the Status. Resolves once it is done, or once it is
 * saved with a message that waits for the agent's turn. Null leaves the file for later, as when the host no longer runs
 * that session. A rejection is logged, and the file is removed as for an applied press.
 */
export type ApplyPress = (sessionId: string, file: HerdrFile) => Promise<StartedFile | null>

/** The most characters of a name or reason from a press file that a log line holds. */
const LOGGED_CHARS = 100

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const logged = (text: string) => clipLabel(text, LOGGED_CHARS)

/**
 * Returns a drain: it applies each press file waiting for a session, oldest first by `fileTime`, and removes the file. It
 * reads a folder only when `owns` says this process runs the session there. Files use a process-specific rename. A
 * file `pressFile` refuses or that cannot be read is logged and removed. One drain of a folder runs at a time, and a
 * drain asked for while one runs runs once more after it, so a press that lands mid-drain is not missed. The drain does
 * not wait for what a file leaves `waiting`, so a message held until the agent's turn ends holds up no file behind it.
 * Each folder's waiting messages run one after another, so they reach the agent in press order. `refused` hears of each
 * file `pressFile` refuses, by the file's name without `.json`. `beforeRemoved` runs after each press is applied and
 * before its file is removed.
 */
export function pressDrainer(
  files: PressFiles,
  owns: (sessionId: string) => Promise<boolean>,
  apply: ApplyPress,
  log: (text: string) => void,
  now = Date.now,
  refused?: (sessionId: string, id: string, reason: string) => void,
  beforeRemoved?: (sessionId: string) => Promise<unknown>,
): (folder: string, sessionId: string, found?: PressFound) => Promise<void> {
  const takenMark = `.${Math.random().toString(36).slice(2)}.taken`
  const draining = new Map<string, { again: boolean; found: PressFound; done: Promise<void> }>()
  const waitingRuns = new Map<string, Promise<void>>()
  const runInOrder = (folder: string, waiting: () => Promise<unknown>, onError: (err: unknown) => void) => {
    const next = (waitingRuns.get(folder) ?? Promise.resolve()).then(waiting).then(() => undefined, onError)
    waitingRuns.set(folder, next)
    void next.then(() => {
      if (waitingRuns.get(folder) === next) waitingRuns.delete(folder)
    })
  }

  const drainOnce = async (folder: string, sessionId: string, found: PressFound) => {
    const names = (await files.list(folder).catch(() => [])).filter(name => /^[\w.-]+\.json$/.test(name)).sort()
    if (names.length === 0 || !(await owns(sessionId).catch(() => false))) return
    const waiting: { path: string; taken: string; file: HerdrFile; at: number }[] = []
    for (const name of names) {
      const path = `${folder}/${name}`
      const taken = `${path}${takenMark}`
      if (
        !(await files.move(path, taken).then(
          () => true,
          () => false,
        ))
      )
        continue
      const read = await files.read(taken).then(pressFile, (err: unknown) => ({
        ok: false as const,
        reason: `not read: ${message(err)}`,
      }))
      if (read.ok && read.file.format === 1) waiting.push({ path, taken, file: read.file, at: now() })
      else {
        const reason = read.ok ? 'Not a Herdr pane press' : read.reason
        log(`Herdr press ${logged(name)} refused: ${logged(reason)}`)
        refused?.(sessionId, name.slice(0, -'.json'.length), reason)
        await files.remove(taken).catch(() => undefined)
      }
    }
    const failed = (file: HerdrFile) => (err: unknown) => log(`Herdr press ${logged(file.id)} failed: ${message(err)}`)
    for (const { path, taken, file, at } of waiting.sort((a, b) => fileTime(a.file) - fileTime(b.file))) {
      const begun = now()
      const started = await apply(sessionId, file).catch((err: unknown) => {
        failed(file)(err)
        return DONE
      })
      if (started) {
        if (isPressFile(file))
          log(
            `Herdr press ${logged(file.id)} taken ${at - fileTime(file)} ms after it was pressed, found by ${found}; its apply began ${begun - at} ms later and took ${now() - begun} ms, with ${started.retries ?? 0} write retries`,
          )
        if (started.waiting) runInOrder(folder, started.waiting, failed(file))
        if (beforeRemoved) await beforeRemoved(sessionId).catch(failed(file))
        await files
          .remove(taken)
          .catch((err: unknown) => log(`Herdr press ${logged(file.id)} not removed: ${message(err)}`))
      } else if (taken !== path) {
        await files
          .move(taken, path)
          .catch((err: unknown) => log(`Herdr press ${logged(file.id)} not put back: ${message(err)}`))
      }
    }
  }

  return async (folder, sessionId, found = 'start') => {
    const running = draining.get(folder)
    if (running) {
      if (!running.again || found === 'wake') running.found = found
      running.again = true
      return running.done
    }
    const entry = { again: false, found, done: Promise.resolve() }
    draining.set(folder, entry)
    entry.done = (async () => {
      try {
        do {
          entry.again = false
          await drainOnce(folder, sessionId, entry.found)
        } while (entry.again)
      } finally {
        draining.delete(folder)
      }
    })()

    return entry.done
  }
}

