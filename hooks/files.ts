import type { Run } from '../core/domain/gh'
import { pressFolder, publishedSessionPath } from '../core/remote/herdr'
import { pressFileProblem, type PressFiles, type PublishFiles } from '../core/remote/herdr-app'
import { sessionFile } from '../core/view/session-files'

type Entry = { kind: string; isLink: boolean; size: number }
export type FileCalls = {
  exists(path: string): Promise<boolean>
  stat(path: string): Promise<Entry>
  list(path: string): Promise<readonly (Entry & { name: string })[]>
  read(path: string): Promise<string>
  write(path: string, text: string): Promise<void>
}

/** Claude exposes no rename or unlink API. Only run file commands against this session's own paths. */
export async function sessionFiles(fs: FileCalls, run: Run, home: string, id: string) {
  const root = `${home}/inbox`
  const state = `${root}/state/claude-code/${sessionFile(id)}`
  const published = publishedSessionPath(home, id)
  const presses = pressFolder(home, id)
  const command = async (...argv: string[]) => {
    const result = await run(argv, { cwd: '/', timeoutMs: 5000 })
    if (result.code !== 0) throw new Error(`${argv[0]} failed (${result.code})`)
  }
  const directory = async (path: string) => {
    const info = await fs.stat(path)
    if (info.isLink || info.kind !== 'dir') throw new Error('Inbox requires real directories')
  }
  await directory(home)
  for (const path of [root, `${root}/state`, `${root}/state/claude-code`, `${root}/sessions`, `${root}/presses`, presses]) {
    if (!(await fs.exists(path))) {
      // Another terminal can create a shared parent between exists and mkdir. Check the result either way.
      await run(['/bin/mkdir', '-m', '700', path], { cwd: '/', timeoutMs: 5000 })
    }
    await directory(path)
  }

  const isPress = (path: string) =>
    path.startsWith(`${presses}/`) && /^[^/\0]+\.json(?:\.[\w-]+\.taken)?$/.test(path.slice(presses.length + 1))
  const temporary = (path: string, base: string) =>
    path.startsWith(`${base}.`) && /^[\w-]+\.tmp$/.test(path.slice(base.length + 1))
  const guard = async (path: string) => {
    await directory(root)
    if (path === presses || isPress(path)) {
      await directory(`${root}/presses`)
      await directory(presses)
    } else if (path === state || temporary(path, state)) {
      await directory(`${root}/state`)
      await directory(`${root}/state/claude-code`)
    } else if (path === published || temporary(path, published)) {
      await directory(`${root}/sessions`)
    } else throw new Error('Not a file of this session')
  }
  const regular = async (path: string) => {
    await guard(path)
    const info = await fs.stat(path)
    if (info.kind !== 'file' || info.isLink) throw new Error('Expected a regular inbox file')
    return info
  }
  const files: PublishFiles & PressFiles = {
    async read(path) {
      const info = await regular(path)
      if (isPress(path)) {
        const problem = pressFileProblem({ isFile: () => true, size: info.size })
        if (problem) throw new Error(problem)
      }
      return fs.read(path)
    },
    async list(path) {
      if (path !== presses) throw new Error('Not the current press folder')
      await guard(path)
      return (await fs.list(path))
        .filter(e => !e.isLink && e.kind === 'file' && isPress(`${path}/${e.name}`))
        .map(e => e.name)
    },
    async write(path, text) {
      if (!temporary(path, published) && !temporary(path, state)) throw new Error('Expected a temporary inbox file')
      await guard(path)
      if (await fs.exists(path)) throw new Error('Inbox temporary file already exists')
      await fs.write(path, text)
    },
    async move(from, to) {
      if (!(isPress(from) && isPress(to)) && !((to === published || to === state) && temporary(from, to)))
        throw new Error('Not a session file move')
      await regular(from)
      if (await fs.exists(to)) await regular(to)
      await command('/bin/mv', '-f', from, to)
    },
    async remove(path) {
      if (path === state || path === presses) throw new Error('Not a disposable session file')
      await guard(path)
      await command('/bin/rm', '-f', path)
    },
    async removeFolder(path) {
      if (path !== presses) throw new Error('Not the current press folder')
      if (!(await fs.exists(path))) return
      for (const name of await files.list(path)) await files.remove(`${path}/${name}`)
      // Never recurse into an unexpected entry or follow a link left by a writer.
      if ((await fs.list(path)).length === 0) await command('/bin/rmdir', path)
    },
  }
  const isFile = async (path: string) => {
    if (path === `${home}/mods/inbox/main.js`) return (await fs.stat(path)).kind === 'file'
    if (path !== state && path !== published) throw new Error('Not a session file')
    if (!(await fs.exists(path))) return false
    await regular(path)
    return true
  }
  return { files, isFile }
}
