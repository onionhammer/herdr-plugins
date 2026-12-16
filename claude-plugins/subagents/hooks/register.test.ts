import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { clean, renderRow, terminalName } from './format'

type Agent = { id: string; type: string; description: string; status: string; parentId?: string }

/**
 * The world beneath the mod: Claude in herdr-core terminal t88, the agents the
 * session lists, and `hc`, which answers `run` with t9, t10, ...
 */
function herdr(on: On, agents: Agent[], { terminal = 't88' as string | null, takenNames = [] as string[] } = {}) {
  const runs: string[][] = []
  const writes = new Map<string, string>()
  const sent: string[] = []
  const removed: string[] = []
  let next = 9
  const clock = mock.clock(on)

  on('env.get', () => ({ value: terminal ?? undefined }))
  on('session.machine', () => ({
    value: { sysname: 'Darwin', release: '25.0.0', machine: 'arm64', packageManagers: [], runtimes: [] },
  }))
  on('session.id', () => ({ value: 's1' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('agent.list', () => ({ value: agents.map(a => ({ kind: 'local_agent', ...a })) as never }))
  on('fs.write', (_, e) => {
    writes.set(e.path, e.text)
    return { value: undefined as never }
  })
  on('fs.remove', (_, e) => {
    removed.push(e.path)
    return { value: undefined as never }
  })
  on('process.open', () => ({ value: {} }))
  on('process.send', (_, e) => {
    sent.push(e.text)
    return { value: undefined as never }
  })
  on('process.close', () => ({ value: undefined as never }))
  on('process.run', (_, e) => {
    const args = e.argv.slice(1)
    runs.push(args)
    const name = args[args.indexOf('--name') + 1]
    const ok = (stdout: string) => ({
      value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    })
    if (args[0] === 'run' && args.includes('--name') && takenNames.includes(name!)) {
      return { value: { exitCode: 1, stdout: '', stderr: 'name taken', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (args[0] === 'run') return ok(JSON.stringify({ address: `t${next++}` }))
    if (args[0] === 'ls') return ok(JSON.stringify({ terminals: [] }))
    return ok('')
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.report', (_, e) => ({ text: e.text }))

  return { runs, writes, sent, removed, clock, starts: () => runs.filter(r => r[0] === 'run') }
}

const ORIGIN = { plugin: 'engine', tier: 'core' } as never

const spawn = (agentId: string, description: string, parentAgentId?: string) => ({
  tool_use_id: 'toolu_1',
  prompt: 'Find where tokens are refreshed.',
  description,
  subagentType: 'Explore',
  provider: ORIGIN,
  parentModel: 'claude-opus-5-5',
  background: false,
  fork: false,
  ...(parentAgentId ? { parentAgentId } : {}),
})

const row = (agentId: string, type: 'user' | 'assistant', content: { type: string; [k: string]: unknown }[]) => ({
  message: { type, content },
  agentId,
})

test('a subagent gets a terminal under Claude, which shows its rows and ends with it', async ($, on) => {
  const agents: Agent[] = [{ id: 'a1', type: 'Explore', description: 'Find the auth code', status: 'running' }]
  const world = herdr(on, agents)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'a1' }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.agent.spawn(spawn('a1', 'Find the auth code') as never)

  const [run] = world.starts()
  expect(run).toEqual([
    'run', '--bg', '--json', '--no-notify', '--rm', '--parent', 't88',
    '--label', 'claude.subagent=a1', '--label', 'claude.session=s1',
    '--name', 'find-the-auth-code',
    '--', 'tail', '-n', '+1', '-f', '/data/logs/a1.log',
  ])
  const head = world.writes.get('/data/logs/a1.log') ?? ''
  expect(head).toContain('\u001b]7501;state=working\u001b\\')
  expect(head).toContain('Find the auth code')

  await $.session.append(row('a1', 'user', [{ type: 'text', text: 'Find where tokens are refreshed.' }]) as never)
  await $.session.append(row('a1', 'assistant', [
    { type: 'thinking', thinking: 'hmm' },
    { type: 'tool_use', id: 'x', name: 'Grep', input: { pattern: 'refresh', path: 'src' } },
  ]) as never)
  await $.session.append(row('a1', 'user', [{ type: 'tool_result', tool_use_id: 'x', content: 'src/a.ts\nsrc/b.ts' }]) as never)

  const shown = world.sent.join('')
  expect(shown).toContain('Find where tokens are refreshed.')
  expect(shown).toContain('Grep(refresh in src)')
  expect(shown).toContain('src/a.ts')
  expect(shown).toContain('+1 lines')
  expect(shown).not.toContain('hmm')

  await $.agent.report({ agentId: 'a1', subagentType: 'Explore', provider: ORIGIN, status: 'completed', text: 'Found it.' })
  expect(world.runs).toContainEqual(['kill', 't9'])
  expect(world.removed).toContain('/data/logs/a1.log')
})

test('a row after the report opens nothing, and a resume opens the viewer again', async ($, on) => {
  const world = herdr(on, [{ id: 'a1', type: 'Explore', description: 'Find it', status: 'running' }])
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.agent.spawn(spawn('a1', 'Find it') as never)
  await $.agent.report({ agentId: 'a1', subagentType: 'Explore', provider: ORIGIN, status: 'completed', text: 'Done.' })
  // The engine still lists it as running while its last row lands.
  await $.session.append(row('a1', 'assistant', [{ type: 'text', text: 'Done.' }]) as never)
  expect(world.starts().length).toBe(1)

  await $.agent.spawn({ ...spawn('a1', 'Find it'), resume: { agentId: 'a1' } } as never)
  expect(world.starts().length).toBe(2)
})

test('paths are shown from the session folder, and a Read says how many lines', async ($, on) => {
  const world = herdr(on, [{ id: 'a1', type: 'Explore', description: 'Find it', status: 'running' }])

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.append(row('a1', 'assistant', [
    { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: '/repo/src/a.ts' } },
  ]) as never)
  await $.session.append({
    ...row('a1', 'user', [{ type: 'tool_result', tool_use_id: 'r', content: '     1\u2192one\n     2\u2192two' }]),
    door: 'tool-result',
    origin: { kind: 'tool', tool: 'Read' },
  } as never)

  const shown = world.sent.join('')
  expect(shown).toContain('Read(src/a.ts)')
  expect(shown).toContain('Read 2 lines')
})

test('outside herdr-core nothing runs', async ($, on) => {
  const world = herdr(on, [{ id: 'a1', type: 'Explore', description: 'x', status: 'running' }], { terminal: null })
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.agent.spawn(spawn('a1', 'x') as never)
  await $.session.append(row('a1', 'assistant', [{ type: 'text', text: 'hi' }]) as never)

  expect(world.runs).toEqual([])
  expect(world.sent).toEqual([])
})

test("an agent the session doesn't list (compaction's fork) gets no terminal", async ($, on) => {
  const world = herdr(on, [])

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.append(row('fork-1', 'assistant', [{ type: 'text', text: 'summary' }]) as never)

  expect(world.starts()).toEqual([])
})

test("a subagent first seen by its rows (a resumed one) gets a terminal, and a subagent's own subagent goes under it", async ($, on) => {
  const agents: Agent[] = [
    { id: 'a1', type: 'general-purpose', description: 'Fix the login test', status: 'running' },
    { id: 'a2', type: 'Explore', description: 'Read the fixtures', status: 'running', parentId: 'a1' },
  ]
  const world = herdr(on, agents)

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.append(row('a1', 'assistant', [{ type: 'text', text: 'Looking.' }]) as never)
  await $.session.append(row('a2', 'assistant', [{ type: 'text', text: 'Reading.' }]) as never)

  const [first, second] = world.starts()
  expect(first?.[first.indexOf('--parent') + 1]).toBe('t88')
  expect(second?.[second.indexOf('--parent') + 1]).toBe('t9')
  expect(second?.[second.indexOf('--name') + 1]).toBe('read-the-fixtures')
})

test('a name already taken gets a number', async ($, on) => {
  const world = herdr(on, [{ id: 'a1', type: 'Explore', description: 'Find the auth code', status: 'running' }], {
    takenNames: ['find-the-auth-code'],
  })
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.agent.spawn(spawn('a1', 'Find the auth code') as never)

  const names = world.starts().map(r => r[r.indexOf('--name') + 1])
  expect(names).toEqual(['find-the-auth-code', 'find-the-auth-code-2'])
})

test('a viewer ends when the session lists its agent as stopped, and turns idle with a teammate', async ($, on) => {
  const agents: Agent[] = [
    { id: 'a1', type: 'Explore', description: 'Find it', status: 'running' },
    { id: 'm1', type: 'teammate', description: 'Reviewer', status: 'running' },
  ]
  const world = herdr(on, agents)

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.append(row('a1', 'assistant', [{ type: 'text', text: 'Looking.' }]) as never)
  await $.session.append(row('m1', 'assistant', [{ type: 'text', text: 'Reviewing.' }]) as never)

  agents[0]!.status = 'killed'
  agents[1]!.status = 'idle'
  await world.clock.advance(4000)

  expect(world.runs).toContainEqual(['kill', 't9'])
  expect(world.runs).not.toContainEqual(['kill', 't10'])
  expect(world.sent.join('')).toContain('\u001b]7501;state=idle\u001b\\')
})

test('/clear ends every viewer', async ($, on) => {
  const world = herdr(on, [{ id: 'a1', type: 'Explore', description: 'Find it', status: 'running' }])
  on('session.end', (_, e) => ({ sessionId: e.sessionId }) as never)

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.session.append(row('a1', 'assistant', [{ type: 'text', text: 'Looking.' }]) as never)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} as never })

  expect(world.runs).toContainEqual(['kill', 't9'])
})

test('text from a tool or the model cannot send escape codes to the terminal', () => {
  const osc52 = 'ok\u001b]52;c;cGF5bG9hZA==\u0007 done\u009b31m'
  expect(clean(osc52)).toBe('ok]52;c;cGF5bG9hZA== done31m')
  const shown = renderRow({ type: 'assistant', content: [{ type: 'text', text: osc52 }] })
  expect(shown).not.toContain('\u001b]52')
  expect(shown).not.toContain('\u0007')
})

test('names fit herdr-core: 1-32 of a-z, 0-9, - and _', () => {
  expect(terminalName('Review the PR: auth & tokens!', 'Explore')).toBe('review-the-pr-auth-tokens')
  expect(terminalName('', 'general-purpose')).toBe('general-purpose')
  expect(terminalName('', '')).toBe('subagent')
  const long = terminalName('a very long description of what this subagent will go and do', 'x', '-2')
  expect(long.length).toBeLessThanOrEqual(32)
  expect(long.endsWith('-2')).toBe(true)
  expect(long).toMatch(/^[a-z0-9_-]+$/)
})
