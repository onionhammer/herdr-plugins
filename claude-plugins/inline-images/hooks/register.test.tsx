import { expect, test } from 'claude-code/testing'

import { fromBase64 } from './decode'

// An 8x4 PNG; a 16x8 JPEG of rgb(200, 40, 40); a 4x2 GIF, blue with a yellow
// first pixel; the head of a WebP (only its first bytes are looked at).
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAMSURBVBhXY2AYeAAAAIQAAZZ8vGUAAAAASUVORK5CYII='
const JPEG =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAIABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxSiiivzc/tU//2Q=='
const GIF =
  'R0lGODlhBAACAPcAAAAAAAAAMwAAZgAAmQAAzAAA/wArAAArMwArZgArmQArzAAr/wBVAABVMwBVZgBVmQBVzABV/wCAAACAMwCAZgCAmQCAzACA/wCqAACqMwCqZgCqmQCqzACq/wDVAADVMwDVZgDVmQDVzADV/wD/AAD/MwD/ZgD/mQD/zAD//zMAADMAMzMAZjMAmTMAzDMA/zMrADMrMzMrZjMrmTMrzDMr/zNVADNVMzNVZjNVmTNVzDNV/zOAADOAMzOAZjOAmTOAzDOA/zOqADOqMzOqZjOqmTOqzDOq/zPVADPVMzPVZjPVmTPVzDPV/zP/ADP/MzP/ZjP/mTP/zDP//2YAAGYAM2YAZmYAmWYAzGYA/2YrAGYrM2YrZmYrmWYrzGYr/2ZVAGZVM2ZVZmZVmWZVzGZV/2aAAGaAM2aAZmaAmWaAzGaA/2aqAGaqM2aqZmaqmWaqzGaq/2bVAGbVM2bVZmbVmWbVzGbV/2b/AGb/M2b/Zmb/mWb/zGb//5kAAJkAM5kAZpkAmZkAzJkA/5krAJkrM5krZpkrmZkrzJkr/5lVAJlVM5lVZplVmZlVzJlV/5mAAJmAM5mAZpmAmZmAzJmA/5mqAJmqM5mqZpmqmZmqzJmq/5nVAJnVM5nVZpnVmZnVzJnV/5n/AJn/M5n/Zpn/mZn/zJn//8wAAMwAM8wAZswAmcwAzMwA/8wrAMwrM8wrZswrmcwrzMwr/8xVAMxVM8xVZsxVmcxVzMxV/8yAAMyAM8yAZsyAmcyAzMyA/8yqAMyqM8yqZsyqmcyqzMyq/8zVAMzVM8zVZszVmczVzMzV/8z/AMz/M8z/Zsz/mcz/zMz///8AAP8AM/8AZv8Amf8AzP8A//8rAP8rM/8rZv8rmf8rzP8r//9VAP9VM/9VZv9Vmf9VzP9V//+AAP+AM/+AZv+Amf+AzP+A//+qAP+qM/+qZv+qmf+qzP+q///VAP/VM//VZv/Vmf/VzP/V////AP//M///Zv//mf//zP///wAAAAAAAAAAAAAAACH5BAEAAPwALAAAAAAEAAIAAAgIAO0VGEiwQEAAOw=='
const WEBP = btoa('RIFF\0\0\0\0WEBPVP8 \0\0\0\0')

const readImage = (base64: string, type: string) => ({
  type: 'image',
  file: { base64, type, originalSize: 100 },
})

const toolUse = (output: unknown) =>
  ({
    plugin: 'inline-images',
    component: 'ToolUse',
    requestId: 'toolu_1',
    viewport: { columns: 120, rows: 40 },
    props: {
      tool_use_id: 'toolu_1',
      tool: 'Read',
      input: { file_path: 'C:/x/shot' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
      output,
    },
  }) as const

type Source = { png?: string; rgba?: string; width?: number; height?: number }
const sourceOf = (el: unknown) => (el as { props: { source: Source } }).props.source

const RAN = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

test('a Read of a PNG draws it as is under its row', async $ => {
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...toolUse(readImage(PNG, 'image/png')), surface })
    expect(sourceOf(await ui.find({ type: 'Image' })).png).toBe(PNG)
    await ui.unmount()
  }
})

test('a Read of a text file draws no picture', async $ => {
  const ui = await $.ui.mount({
    ...toolUse({ type: 'text', file: { filePath: 'a.ts', content: 'x', numLines: 1, startLine: 1, totalLines: 1 } }),
    surface: 'terminal',
  })
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  await ui.unmount()
})

test('a JPEG is decoded in the mod, with no program run', async ($, on) => {
  on('process.run', () => {
    throw new Error('no program should run for a JPEG')
  })
  const ui = await $.ui.mount({ ...toolUse(readImage(JPEG, 'image/jpeg')), surface: 'terminal' })
  const source = sourceOf(await ui.find({ type: 'Image' }))
  expect([source.width, source.height]).toEqual([16, 8])
  const px = fromBase64(source.rgba ?? '')
  expect(px.length).toBe(16 * 8 * 4)
  expect(Math.abs(px[0]! - 200)).toBeLessThan(12)
  expect(Math.abs(px[1]! - 40)).toBeLessThan(12)
  expect(Math.abs(px[2]! - 40)).toBeLessThan(12)
  expect(px[3]).toBe(255)
  await ui.unmount()
})

test('a GIF is decoded in the mod', async $ => {
  const ui = await $.ui.mount({ ...toolUse(readImage(GIF, 'image/gif')), surface: 'terminal' })
  const source = sourceOf(await ui.find({ type: 'Image' }))
  expect([source.width, source.height]).toEqual([4, 2])
  const px = Array.from(fromBase64(source.rgba ?? ''))
  expect(px.slice(0, 4)).toEqual([255, 255, 0, 255])
  expect(px.slice(4, 8)).toEqual([0, 0, 255, 255])
  expect(px.slice(28, 32)).toEqual([0, 0, 255, 255])
  await ui.unmount()
})

test('a WebP on Windows goes through PowerShell', async ($, on) => {
  const ran: string[][] = []
  on('session.machine', () => ({ value: { sysname: 'Windows_NT', release: '10', machine: 'x86_64', packageManagers: [], runtimes: [] } }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { ...RAN, stdout: PNG } }
  })
  const ui = await $.ui.mount({ ...toolUse(readImage(WEBP, 'image/webp')), surface: 'terminal' })
  expect(sourceOf(await ui.find({ type: 'Image' })).png).toBe(PNG)
  expect(ran.map(argv => argv[0])).toEqual(['powershell.exe'])
  await ui.unmount()
})

test('a WebP on macOS goes through sips, and its files are removed', async ($, on) => {
  // Keyed by file name: on a Windows test host the engine spells /tmp as C:\tmp.
  const files = new Map<string, string>()
  const name = (path: string) => path.split(/[\\/]/).pop() ?? path
  const ran: string[][] = []
  on('session.machine', () => ({ value: { sysname: 'Darwin', release: '24', machine: 'arm64', packageManagers: [], runtimes: [] } }))
  on('env.get', () => ({ value: '/tmp/' }))
  on('fs.write', (_, e) => {
    files.set(name(e.path), 'in')
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    files.set(name(e.argv[e.argv.length - 1]!), 'out')
    return { value: { ...RAN, stdout: '' } }
  })
  on('fs.exists', (_, e) => ({ value: files.has(name(e.path)) }))
  on('fs.read', () => ({ value: { base64: PNG } }))
  on('fs.remove', (_, e) => {
    files.delete(name(e.path))
    return { value: undefined }
  })
  const ui = await $.ui.mount({ ...toolUse(readImage(WEBP, 'image/webp')), surface: 'terminal' })
  expect(sourceOf(await ui.find({ type: 'Image' })).png).toBe(PNG)
  expect(ran.map(argv => argv[0])).toEqual(['sips'])
  expect(ran[0]![ran[0]!.length - 3]).toMatch(/^\/tmp\/inline-images-.*\.webp$/)
  expect(files.size).toBe(0)
  await ui.unmount()
})

test('a folded group of reads draws its pictures, sharing one budget', async $ => {
  const call = (id: string, output: unknown) => ({
    tool_use_id: id,
    tool: 'Read',
    input: { file_path: `C:/x/${id}` },
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    output,
  })
  const ui = await $.ui.mount({
    plugin: 'inline-images',
    component: 'ToolGroup',
    requestId: 'g1',
    surface: 'terminal',
    viewport: { columns: 120, rows: 40 },
    props: {
      isActive: false,
      isExpanded: false,
      calls: [call('a', readImage(PNG, 'image/png')), call('b', readImage(JPEG, 'image/jpeg'))],
    },
  })
  const sources = (await ui.findAll({ type: 'Image' })).map(sourceOf)
  expect(sources).toHaveLength(2)
  expect(sources[0]!.png).toBe(PNG)
  expect([sources[1]!.width, sources[1]!.height]).toEqual([16, 8])
  await ui.unmount()
})

const VIEWER = {
  plugin: 'inline-images',
  component: 'Pane',
  requestId: 'inline-images-viewer',
  props: {
    title: 'Image',
    isFocused: true,
    bodyColumns: 120,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

type Cells = { columns: number; rows: number }
const cellsOf = (el: unknown) => (el as { props: Cells }).props

test('a click on a picture opens it larger, and a click there closes it', async ($, on) => {
  const opened: { id: string; placement?: string; closeOnEscape?: boolean }[] = []
  const closed: string[] = []
  on('ui.open', (_, e) => {
    opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    closed.push(e.id)
    return { value: undefined }
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    opened.length = 0
    closed.length = 0
    const ui = await $.ui.mount({ ...toolUse(readImage(JPEG, 'image/jpeg')), surface })
    const inline = cellsOf(await ui.find({ type: 'Image' }))

    await ui.press({ key: 'view-toolu_1-0' })
    expect(opened.map(o => [o.id, o.placement, o.closeOnEscape])).toEqual([['inline-images-viewer', 'full', true]])

    const viewer = await $.ui.mount({ ...VIEWER, surface })
    const image = await viewer.find({ type: 'Image' })
    expect([sourceOf(image).width, sourceOf(image).height]).toEqual([16, 8])
    expect(cellsOf(image).columns).toBeGreaterThan(inline.columns)
    expect(cellsOf(image).rows).toBeGreaterThan(inline.rows)

    await viewer.press({ key: 'close' })
    expect(closed).toEqual(['inline-images-viewer'])
    await viewer.unmount()
    await ui.unmount()
  }
})

test('the viewer fits a large picture inside the window', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  // A 2000x500 PNG: only its header is read.
  const head = new Uint8Array(33)
  head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  head.set([0, 0, 2000 >> 8, 2000 & 255, 0, 0, 500 >> 8, 500 & 255], 16)
  const wide = btoa(String.fromCharCode(...head))

  const ui = await $.ui.mount({ ...toolUse(readImage(wide, 'image/png')), surface: 'terminal' })
  await ui.press({ key: 'view-toolu_1-0' })

  const viewer = await $.ui.mount({ ...VIEWER, surface: 'terminal' })
  const cells = cellsOf(await viewer.find({ type: 'Image' }))
  expect(cells).toMatchObject({ columns: 119, rows: 15 })
  await viewer.unmount()
  await ui.unmount()
})

test("the desktop app's right-click menu on a row with a picture offers the larger view", async ($, on) => {
  const opened: string[] = []
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  const menu = (requestId: string) =>
    ({
      plugin: 'inline-images',
      surface: 'desktop',
      component: 'ContextMenu',
      props: { row: { component: 'ToolUse', requestId } },
    }) as const

  const row = await $.ui.mount({ ...toolUse(readImage(PNG, 'image/png')), surface: 'desktop' })

  const other = await $.ui.mount(menu('toolu_other'))
  expect(await other.find({ type: 'Button' })).toBeUndefined()
  await other.unmount()

  const ui = await $.ui.mount(menu('toolu_1'))
  await ui.press({ key: 'menu-view-0' })
  expect(opened).toEqual(['inline-images-viewer'])
  await ui.unmount()
  await row.unmount()
})

test('/view-image opens the newest picture', async ($, on) => {
  const opened: string[] = []
  on('command.register', () => ({ value: { command: 'view-image' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const row = await $.ui.mount({ ...toolUse(readImage(PNG, 'image/png')), surface: 'terminal' })
  const ran = await $.command.run({ command: 'view-image', args: '' } as Parameters<typeof $.command.run>[0])
  expect(ran.text).toMatch(/^Showing \[image 8x4 png\]/)
  expect(opened).toEqual(['inline-images-viewer'])
  await row.unmount()
})
