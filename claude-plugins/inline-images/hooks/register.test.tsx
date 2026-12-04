import { expect, test } from 'claude-code/testing'

// An 8x4 PNG and the head of a JPEG, as a Read result carries them.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAMSURBVBhXY2AYeAAAAIQAAZZ8vGUAAAAASUVORK5CYII='
const JPEG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMC'

const readImage = (base64: string, type: 'image/png' | 'image/jpeg') => ({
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
      input: { file_path: 'C:/x/shot.png' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
      output,
    },
  }) as const

test('a Read of a PNG draws the picture under its row', async $ => {
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...toolUse(readImage(PNG, 'image/png')), surface })
    const img = await ui.find({ type: 'Image' })
    expect(img).toBeDefined()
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

test('a JPEG draws once its converted PNG is in state', async ($, on) => {
  on('state.get', () => ({ value: { value: PNG, version: 1 } }))
  const ui = await $.ui.mount({ ...toolUse(readImage(JPEG, 'image/jpeg')), surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await ui.unmount()
})

test('a JPEG not yet converted draws the row alone', async $ => {
  const ui = await $.ui.mount({ ...toolUse(readImage(JPEG, 'image/jpeg')), surface: 'terminal' })
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  await ui.unmount()
})

test('a folded group of reads draws its pictures', async $ => {
  const ui = await $.ui.mount({
    plugin: 'inline-images',
    component: 'ToolGroup',
    requestId: 'g1',
    surface: 'terminal',
    viewport: { columns: 120, rows: 40 },
    props: {
      isActive: false,
      isExpanded: false,
      calls: [
        {
          tool_use_id: 'toolu_2',
          tool: 'Read',
          input: { file_path: 'C:/x/a.png' },
          isRunning: false,
          isErrored: false,
          isInterrupted: false,
          output: readImage(PNG, 'image/png'),
        },
      ],
    },
  })
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await ui.unmount()
})
