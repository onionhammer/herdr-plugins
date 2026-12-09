import type { On, RenderSurface } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const SAVED = 'C:\\Users\\me\\.config\\herdr-app\\read-aloud\\replies\\t6q.json'

// A disk in memory, beneath the plugin, and a terminal (or no surface) for the session.
function setup(on: On, env: Record<string, string>, surfaces: readonly RenderSurface[] = ['terminal']) {
  const files = new Map<string, string>()
  mock.env(on, env)
  on('session.surfaces', () => ({ value: surfaces }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_, e) => {
    const text = files.get(e.path)
    return text === undefined ? { deny: `ENOENT: ${e.path}` } : { value: text }
  })
  on('fs.remove', (_, e) => {
    files.delete(e.path)
    return { value: undefined }
  })
  // What the engine answers beneath the plugin at a turn's and a session's end.
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  return files
}

const END = { reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as const

const answered = (answer: string, turnId = 'turn-1') =>
  ({ answer, reason: 'answer', turnId, durationMs: 1200, isAborted: false }) as const

test("an answered turn is saved under the terminal's id", async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: 't6q', USERPROFILE: 'C:\\Users\\me' })

  await $.turn.complete(answered('All done. The tests pass.'))

  const saved = JSON.parse(files.get(SAVED) ?? 'null')
  expect(saved).toEqual({ terminal: 't6q', text: 'All done. The tests pass.', at: expect.any(Number), turn: 'turn-1' })
})

test('HERDR_APP_HOME wins over the home folder', async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: 't7', HOME: '/home/me', HERDR_APP_HOME: '/srv/herdr' })

  await $.turn.complete(answered('Hi'))

  // On Windows the engine gives a rooted path its drive: C:\srv\herdr\...
  expect([...files.keys()]).toEqual([expect.stringMatching(/[\\/]srv[\\/]herdr[\\/]read-aloud[\\/]replies[\\/]t7\.json$/)])
})

test('outside a herdr-core terminal nothing is written', async ($, on) => {
  const files = setup(on, { USERPROFILE: 'C:\Users\me' })
  await $.turn.complete(answered('No terminal id'))
  expect(files.size).toBe(0)
})

test('a -p run (no terminal draws it) writes nothing, so it never replaces the session that started it', async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: 't6q', USERPROFILE: 'C:\Users\me' }, [])
  await $.turn.complete(answered('A -p run'))
  expect(files.size).toBe(0)
})

test('subagents, interrupted turns and empty answers write nothing', async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: 't6q', USERPROFILE: 'C:\Users\me' })
  await $.turn.complete({ ...answered('A subagent'), agentId: 'a1' })
  await $.turn.complete({ ...answered('Cut short'), reason: 'aborted', isAborted: true })
  await $.turn.complete(answered('   '))
  expect(files.size).toBe(0)
})

test('a terminal id that is not an address is not used as a file name', async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: '../../evil', USERPROFILE: 'C:\\Users\\me' })

  await $.turn.complete(answered('Hi'))

  expect(files.size).toBe(0)
})

test("the session's end removes its own reply, not another session's", async ($, on) => {
  const files = setup(on, { HC_TERMINAL_ID: 't6q', USERPROFILE: 'C:\\Users\\me' })

  await $.turn.complete(answered('Mine', 'turn-1'))
  files.set(SAVED, JSON.stringify({ terminal: 't6q', text: 'Theirs', at: 1, turn: 'other' }))
  await $.session.end(END)
  expect(files.has(SAVED)).toBe(true)

  await $.turn.complete(answered('Mine again', 'turn-2'))
  await $.session.end(END)
  expect(files.has(SAVED)).toBe(false)
})
