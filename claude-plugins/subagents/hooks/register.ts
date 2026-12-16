// Gives each subagent of a Claude Code session running in Herdr a terminal of
// its own, started with `hc run` from Claude's terminal: herdr-core records
// Claude's terminal as its parent, so Herdr's agents list shows the subagent
// under its agent, and a click peeks at what it is doing. The terminal follows
// a log this mod writes the subagent's conversation to, and ends with the run.

import type { AgentStatus, Child, EngineInterface, Register } from 'claude-code'

import { header, renderRow, statusCode, terminalName, type HerdrState } from './format'
import { appendArgv, followArgv } from './programs'

type Engine = EngineInterface

type Viewer = {
  /** The subagent's id, as `$.agent.list()` gives it. */
  id: string
  /** Its herdr-core terminal (`t7`). */
  address: string
  /** The file that terminal follows. */
  log: string
  /** A held writer (`cat >> log`, or PowerShell's on Windows), which this load writes the log through. */
  writer?: Child
  /** Writes in the order they were asked for. */
  chain: Promise<void>
  state: HerdrState
  born: number
}

/** Labels on each viewer terminal, so a reloaded mod finds its own again. */
const AGENT_LABEL = 'claude.subagent'
const SESSION_LABEL = 'claude.session'

const ENDED: ReadonlySet<AgentStatus> = new Set(['completed', 'failed', 'killed'])
/** How often the viewers are checked against the session's agents. */
const SWEEP_MS = 4000
/** How long a viewer may wait for its agent to be listed. */
const GRACE_MS = 15_000

const safe = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '_')

/** Claude's own terminal ($HC_TERMINAL_ID); unset outside herdr-core, which turns the mod off. */
let home: string | undefined
/** Whether Claude runs on Windows, where the viewers' programs are PowerShell's. */
let windows = false
let logs = ''
/** The session's folder, which tool calls' paths are shown under. */
let cwd = ''
const viewers = new Map<string, Viewer>()
/** Each agent's viewer, or undefined for one not shown, decided once per run. */
const decided = new Map<string, Promise<Viewer | undefined>>()

function hc($: Engine, args: string[]) {
  return $.process.run(['hc', ...args], { timeoutMs: 10_000 })
}

async function start($: Engine) {
  home = undefined
  viewers.clear()
  decided.clear()
  const terminal = await $.env.get('HC_TERMINAL_ID')
  if (!terminal) return
  windows = /windows|mingw|msys|cygwin/i.test((await $.session.machine()).sysname)
  if ((await hc($, ['--version'])).exitCode !== 0) return
  const data = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  if (!data) return
  logs = `${data}/logs`
  home = terminal
  await adopt($)
  $.clock.every(SWEEP_MS, () => void sweep($).catch(() => {}))
}

/** After a reload: the viewers this session already has, by their labels. */
async function adopt($: Engine) {
  const session = await $.session.id()
  const ran = await hc($, ['ls', '--json', '--label', `${SESSION_LABEL}=${session}`])
  if (ran.exitCode !== 0) return
  const listed = (JSON.parse(ran.stdout) as { terminals?: { address: string; state: string }[] }).terminals ?? []
  const now = await $.clock.now()
  for (const t of listed) {
    if (t.state !== 'live') continue
    const got = await hc($, ['get', t.address, '--json'])
    const id = got.exitCode === 0 ? (JSON.parse(got.stdout) as { labels?: Record<string, string> }).labels?.[AGENT_LABEL] : undefined
    if (!id || viewers.has(id)) continue
    const v: Viewer = { id, address: t.address, log: `${logs}/${safe(id)}.log`, chain: Promise.resolve(), state: 'working', born: now }
    viewers.set(id, v)
    decided.set(id, Promise.resolve(v))
  }
}

/** Starts a viewer: writes its log's first lines, then a terminal following it. */
async function open($: Engine, id: string, type: string, description: string, parentId?: string) {
  const log = `${logs}/${safe(id)}.log`
  await $.fs.write(log, header(type, description))
  // A subagent's own subagents go under its viewer, the rest under Claude.
  const parent = (parentId && viewers.get(parentId)?.address) || home!
  const session = await $.session.id()
  const args = ['run', '--bg', '--json', '--no-notify', '--rm', '--parent', parent]
  args.push('--label', `${AGENT_LABEL}=${id}`, '--label', `${SESSION_LABEL}=${session}`)
  // Names are unique among live terminals: a second "explore-auth" is "explore-auth-2".
  for (const suffix of ['', '-2', '-3', undefined]) {
    const name = suffix === undefined ? [] : ['--name', terminalName(description, type, suffix)]
    const ran = await hc($, [...args, ...name, '--', ...followArgv(log, windows)])
    if (ran.exitCode !== 0) continue
    const address = (JSON.parse(ran.stdout) as { address?: string }).address
    if (!address) break
    const v: Viewer = { id, address, log, chain: Promise.resolve(), state: 'working', born: await $.clock.now() }
    viewers.set(id, v)
    return v
  }
  await $.fs.remove(log).catch(() => {})
  return undefined
}

/**
 * The viewer of agent `id`, started the first time one of its rows is seen,
 * if the session lists it as a running subagent or teammate (the engine's
 * own forks, such as compaction's, are not listed).
 */
function viewerFor($: Engine, id: string) {
  let found = decided.get(id)
  if (!found) {
    found = (async () => {
      const info = (await $.agent.list()).find(a => a.id === id)
      if (!info || ENDED.has(info.status)) return undefined
      return open($, id, info.type, info.description, info.parentId)
    })().catch(() => undefined)
    decided.set(id, found)
  }
  return found
}

async function write($: Engine, v: Viewer, text: string) {
  v.writer ??= (await $.process.open({ argv: appendArgv(v.log, windows) })).token
  await $.process.send({ token: v.writer, text })
}

/** Adds text to a viewer's log, after what was asked for before it. */
function append($: Engine, v: Viewer, text: string) {
  v.chain = v.chain.then(() => write($, v, text)).catch(() => {
    v.writer = undefined
  })
  return v.chain
}

/** Ends a viewer: its terminal, its writer and its log. */
async function close($: Engine, id: string) {
  // Rows can trail the end of a run: they open nothing until a resume spawns it again.
  decided.set(id, Promise.resolve(undefined))
  const v = viewers.get(id)
  if (!v) return
  viewers.delete(id)
  await v.chain
  if (v.writer) await $.process.close({ token: v.writer }).catch(() => {})
  await hc($, ['kill', v.address]).catch(() => {})
  await $.fs.remove(v.log).catch(() => {})
}

/**
 * Ends the viewers whose agents have ended (a stop, a teammate, anything
 * `agent.report` doesn't hear), and keeps each one's status in step.
 */
async function sweep($: Engine) {
  if (!viewers.size) return
  const agents = await $.agent.list()
  const now = await $.clock.now()
  for (const v of [...viewers.values()]) {
    const info = agents.find(a => a.id === v.id)
    if (info ? ENDED.has(info.status) : now - v.born > GRACE_MS) {
      await close($, v.id)
      continue
    }
    const state: HerdrState = info?.status === 'idle' ? 'idle' : 'working'
    if (info && state !== v.state) {
      v.state = state
      await append($, v, statusCode(state))
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    cwd = e.cwd
    await start($).catch(() => {
      home = undefined
    })
    return started
  })

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    const id = spawned.agentId
    // A workflow's agents are left out: nothing says when each one ends.
    if (!home || !id || e.workflow) return spawned
    try {
      // A new subagent, or a resume of one whose viewer has closed.
      if (!(await decided.get(id))) {
        const started = open($, id, e.subagentType, e.description, e.parentAgentId).catch(() => undefined)
        decided.set(id, started)
        await started
      }
    } catch {
      // The subagent runs on without a viewer.
    }
    return spawned
  }).catch(($, e, next) => next(e))

  on('session.append', async ($, e, next) => {
    const stored = await next(e)
    const id = e.agentId
    if (!home || !id) return stored
    try {
      const text = renderRow(e.message, { cwd, tool: e.origin?.kind === 'tool' ? e.origin.tool : undefined })
      const v = await viewerFor($, id)
      if (v && text) await append($, v, text)
    } catch {
      // A row the viewer misses; the conversation is untouched.
    }
    return stored
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const delivered = await next(e)
    if (home) await close($, e.agentId).catch(() => {})
    return delivered
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    // A /clear goes on in the same terminal: its subagents are gone.
    await Promise.all([...viewers.keys()].map(id => close($, id).catch(() => {})))
    decided.clear()
    return next(e)
  })
}
