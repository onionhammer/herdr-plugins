// What a subagent's viewer terminal prints: its header, each row of its
// conversation, and the escape codes that tell Herdr its status.

const ESC = '\u001b'

export type HerdrState = 'working' | 'idle'

/** Herdr's status report (OSC 7501), the form herdr-core reads. */
export const statusCode = (state: HerdrState) => `${ESC}]7501;state=${state}${ESC}\\`

/** The terminal's title (OSC 2), which a peek shows. */
export const titleCode = (text: string) => `${ESC}]2;${oneLine(text, 120)}\u0007`

const dim = (s: string) => `${ESC}[2m${s}${ESC}[22m`
const bold = (s: string) => `${ESC}[1m${s}${ESC}[22m`
const red = (s: string) => `${ESC}[31m${s}${ESC}[39m`
const cyan = (s: string) => `${ESC}[36m${s}${ESC}[39m`

/**
 * Text from the model or a tool, made safe to print: no escape codes or other
 * control characters, which could set the clipboard, the title or the status.
 */
export function clean(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

function oneLine(text: string, max: number): string {
  const line = clean(text).replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

const indent = (text: string, pad = '  ') =>
  text
    .split('\n')
    .map(l => (l ? pad + l : l))
    .join('\n')

/** At most `max` lines of `text`, then how many more there were. */
function firstLines(text: string, max: number): string {
  const lines = clean(text).replace(/\n+$/, '').split('\n')
  if (lines.length <= max) return lines.join('\n')
  return `${lines.slice(0, max).join('\n')}\n${dim(`… +${lines.length - max} lines`)}`
}

/**
 * A terminal name for herdr-core: 1-32 of a-z, 0-9, - and _, from the task's
 * description, else its agent type. `suffix` tells two of the same apart.
 */
export function terminalName(description: string, type: string, suffix = ''): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  const base = slug(description) || slug(type) || 'subagent'
  const room = 32 - suffix.length
  return base.slice(0, room).replace(/-+$/, '') + suffix
}

/** The first lines a viewer prints: its title, status, and what it is. */
export function header(type: string, description: string): string {
  const what = description ? `${bold(oneLine(type, 40))} ${dim('·')} ${oneLine(description, 160)}` : bold(oneLine(type, 40))
  return `${titleCode(description ? `${type}: ${description}` : type)}${statusCode('working')}${cyan('●')} ${what}\n`
}

type Block = { type: string; [field: string]: unknown }
export type Row = {
  type: 'user' | 'assistant' | 'attachment' | 'system'
  isMeta?: true
  content: readonly Block[]
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

/** Where a row is shown from: the session's folder, and the tool a result is of. */
export type RowContext = { cwd?: string; tool?: string }

/** A path under the session's folder, written from there. */
const relative = (text: string, cwd = '') =>
  cwd && text.startsWith(`${cwd}/`) ? text.slice(cwd.length + 1) : text

/** The few words that say what a tool call does, as Claude Code's own rows do. */
export function toolSummary(name: string, input: unknown, cwd?: string): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const pick =
    str(i.command) ??
    str(i.file_path) ??
    str(i.notebook_path) ??
    (str(i.pattern) && (str(i.path) ? `${i.pattern} in ${i.path}` : str(i.pattern))) ??
    str(i.url) ??
    str(i.query) ??
    str(i.description) ??
    str(i.prompt) ??
    Object.values(i).find((v): v is string => typeof v === 'string')
  return pick === undefined ? name : `${name}(${oneLine(relative(pick, cwd), 100)})`
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(b => {
      const block = b as Block
      if (block.type === 'text') return str(block.text) ?? ''
      if (block.type === 'image') return '[image]'
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

/** One line under a tool call: its first line of output, or its error. */
function resultLine(block: Block, tool?: string): string {
  const text = clean(resultText(block.content)).trim()
  const lines = text ? text.split('\n') : []
  const first = oneLine(lines[0] ?? '', 120)
  if (block.is_error === true) return `  ⎿ ${red(first ? `Error: ${first}` : 'Error')}\n`
  if (!first) return `  ⎿ ${dim('(no output)')}\n`
  if (tool === 'Read') return `  ⎿ ${dim(`Read ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`)}\n`
  const more = lines.length > 1 ? dim(` … +${lines.length - 1} lines`) : ''
  return `  ⎿ ${dim(first)}${more}\n`
}

/**
 * What a viewer prints for one row of the subagent's conversation, or '' for
 * a row it leaves out (reminders, attachments, notices, thinking).
 */
export function renderRow(row: Row, { cwd, tool }: RowContext = {}): string {
  if (row.isMeta || row.type === 'attachment' || row.type === 'system') return ''
  let out = ''
  for (const block of row.content) {
    if (row.type === 'assistant') {
      if (block.type === 'text') {
        const text = clean(str(block.text) ?? '').trim()
        if (text) out += `\n${text}\n\n`
      } else if (block.type === 'tool_use') {
        out += `${cyan('●')} ${bold(toolSummary(str(block.name) ?? 'tool', block.input, cwd))}\n`
      }
    } else if (block.type === 'tool_result') {
      out += resultLine(block, tool)
    } else if (block.type === 'text') {
      // The task, or a message sent to the subagent later.
      const text = str(block.text)?.trim()
      if (text) out += `${dim(indent(firstLines(text, 12)))}\n\n`
    }
  }
  return out
}
