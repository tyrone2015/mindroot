import { expect, test } from '@playwright/test'
import { newMap, node } from './helpers'

test('Save a copy (⇧⌘S) downloads a Mindroot file that keeps the whole map', async ({ page }) => {
  await newMap(page, '# Plan\n- A\n- B')
  await node(page, 'A').click() // the shortcut is handled on the map
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  expect(download.suggestedFilename()).toBe('Plan.mindroot.json')
  const file = JSON.parse((await (await download.createReadStream()).toArray()).join(''))
  expect(file.meta.title).toBe('Plan')
  expect(Object.values(file.nodes).map((n) => (n as { text: string }).text).sort()).toEqual(['A', 'B', 'Plan'])
})

test('Save now (⌘S) still saves the map in place and says so', async ({ page }) => {
  await newMap(page, '# Plan\n- A')
  await node(page, 'A').click()
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
})
