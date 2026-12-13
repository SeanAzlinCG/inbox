import type { RowPress } from '../domain/presses'
import { isPrPress, type PrPress } from '../view/pr-press'

const readOnly = {
  'pr-open': true, 'thread-open': true, log: true, 'pr-dismiss': true,
  'pr-undo': true, 'pr-refresh': true, 'pr-clear-finished': true,
}

/** Also enforce this at admission: an older pane can still write these presses. */
export function unavailableAction(p: RowPress | PrPress): string | null {
  if (isPrPress(p)) return Object.hasOwn(readOnly, p.action) ? null : 'GitHub is read-only in this Inbox.'
  if (p.action === 'compare' || p.action === 'issue' || p.action === 'resume' || p.action === 'previews')
    return 'This action is not available in the Herdr host.'
  return null
}
