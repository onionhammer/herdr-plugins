import type { EngineInterface, Register } from 'claude-code'

// Herdr's read-aloud mod speaks Claude's last reply. Herdr can't see the
// reply itself, so at the end of each answered turn this writes it to
//   <Herdr's app folder>/read-aloud/replies/<terminal>.json
// where <terminal> is the herdr-core terminal Claude runs in (HC_TERMINAL_ID,
// which herdr-core sets in every terminal it runs). The app folder is
// $HERDR_APP_HOME, else ~/.config/herdr-app. Outside a herdr-core terminal,
// and in runs nobody watches (`claude -p`, a subagent), it does nothing.
//
// The file is replaced each turn and removed when the session ends.

export type Reply = {
  terminal: string
  text: string
  /** ms since the epoch, when the turn ended */
  at: number
  turn: string
}

// herdr-core addresses: letters and digits ("t6q"). Anything else is not used
// as a file name.
const TERMINAL = /^[A-Za-z0-9_-]{1,64}$/

async function replyPath($: EngineInterface): Promise<string | undefined> {
  const terminal = await $.env.get('HC_TERMINAL_ID')
  if (!terminal || !TERMINAL.test(terminal)) return undefined
  const appHome = await $.env.get('HERDR_APP_HOME')
  // USERPROFILE first: on Windows HOME may be a Unix-style path some shells set.
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))
  const base = appHome || (home && join(home, '.config', 'herdr-app'))
  return base ? join(base, 'read-aloud', 'replies', `${terminal}.json`) : undefined
}

function join(first: string, ...rest: string[]): string {
  const sep = first.includes('\\') && !first.includes('/') ? '\\' : '/'
  return [first.replace(/[\\/]+$/, ''), ...rest].join(sep)
}

// A person is at this session's prompt: a terminal draws it. Not for `-p`
// runs or the SDK (say a `claude -p` started from this session's shell, which
// inherits HC_TERMINAL_ID and would otherwise replace this session's reply).
async function isWatched($: EngineInterface): Promise<boolean> {
  return (await $.session.surfaces()).includes('terminal')
}

export const register: Register = on => {
  // The turns this session wrote, so it only ever removes its own reply.
  const written = new Set<string>()

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined || e.reason !== 'answer' || !e.answer.trim()) return result
    try {
      if (!(await isWatched($))) return result
      const path = await replyPath($)
      if (!path) return result
      const terminal = path.replace(/^.*[\\/]/, '').replace(/\.json$/, '')
      const reply: Reply = { terminal, text: e.answer, at: Date.now(), turn: e.turnId }
      await $.fs.write(path, JSON.stringify(reply))
      written.add(e.turnId)
    } catch {
      // Reading aloud is a nicety: a failed write never touches the turn.
    }
    return result
  })

  on('session.end', async ($, e, next) => {
    try {
      const path = await replyPath($)
      if (path && written.size && (await $.fs.exists(path))) {
        const saved = JSON.parse(await $.fs.read(path)) as Partial<Reply>
        if (saved.turn && written.has(saved.turn)) await $.fs.remove(path)
      }
    } catch {}
    return next(e)
  })
}
