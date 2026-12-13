/**
 * Runs a command and never throws: a command still running at `timeoutMs` ends with code -2, and one that cannot
 * start, is killed or overflows its output ends with code -1. A runner that can tell also gives the `signal` that
 * ended the command, and the `errorCode` of a command that could not start or overflowed, such as `ENOENT`.
 */
export type Run = (
  args: string[],
  opts: { cwd: string; timeoutMs: number; env?: Record<string, string> },
) => Promise<{ code: number; stdout: string; stderr: string; signal?: string; errorCode?: string }>

export const GH_TIMEOUT_MS = 20_000

export const UNSTARTABLE_CODE = -1

export const TIMED_OUT_CODE = -2

