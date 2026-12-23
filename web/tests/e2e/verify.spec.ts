import { expect } from '@playwright/test'
import { body, save, test, title } from './helpers'
import { capture, modeSwitch, openSample, switchMode } from './reviewHelpers'

test('Show only the caret on autofocus and click and show focus indicators for Tab and Shift+Tab', async ({ page }) => {
  await page.goto('/')
  const editor = body(page)
  await expect(editor).toBeFocused()
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 840 })
    await expect(editor).toHaveCSS('outline-style', 'none')
    await expect(editor).toHaveCSS('caret-color', 'rgb(54, 95, 80)')
    expect(await editor.evaluate(node => getComputedStyle(node, '::before').content)).toBe('none')
    await capture(page, 'blank-' + width)
    await page.keyboard.press('Shift+Tab')
    await expect(title(page)).toBeFocused()
    await expect(title(page)).not.toHaveCSS('box-shadow', 'none')
    await page.keyboard.press('Tab')
    await expect(editor).toBeFocused()
    await expect(editor).toHaveCSS('outline-style', 'solid')
    await editor.click()
    await expect(editor).toHaveCSS('outline-style', 'none')
    await title(page).click()
    await expect(title(page)).toHaveCSS('box-shadow', 'none')
    await editor.click()
  }
})

test('Show the default title and source in AI-only mode after clearing the sample title', async ({ page }) => {
  await openSample(page)
  await title(page).fill('')
  await expect(title(page)).toHaveValue('')
  await switchMode(page, '只看 AI')
  await expect(page.getByRole('heading')).toHaveText('无标题随笔')
  await expect(page.locator('section footer')).toContainText('非实时模型输出')
})

test('Scroll to the end of a long document in mobile dark mode and keep unsaved toolbar controls visible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 840 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await openSample(page)
  await expect(page.getByRole('button', { name: '按住对照' })).toHaveCount(0)
  await page.locator('[data-id=p2]').click()
  await page.keyboard.insertText('连续记录每个测点的变化。'.repeat(70))
  await expect(page.getByRole('status')).toHaveText('未保存更改')
  await expect(page.getByRole('banner')).toBeInViewport({ ratio: 1 })
  await expect(modeSwitch(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: '更多操作' })).toBeInViewport({ ratio: 1 })
  await save(page)
  await page.mouse.wheel(0, 100000)
  await expect(page.locator('footer')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Show a divider after 8 px of wheel scrolling without changing toolbar height', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 840 })
  await openSample(page)
  await switchMode(page, '只看我')
  const paragraphs = [
    '这次把沿翼展的测点位置也标在图上。靠近翼根的测点排得密，靠近翼尖的测点较远。比较两条曲线之前，先把两组记录换到同一套坐标下。',
    '先固定总载荷，只改变翼根和翼尖之间的分配。把投影结果逐项记下来，再看哪些截面的差别在投影后保留下来。',
    '第二次计算时增加一个测点。原先两条几乎重合的曲线，在新增测点附近开始分开。这里还需要对照测量记录，检查差别是否超过仪器的分辨率。',
    '接下来单独比较每一阶振型的贡献，同时保留各截面的剪力与弯矩。若只保存最后一列数值，回看时很难区分两次计算的条件。',
    '图中还缺少一条基准线。先用未加载时的记录校正零点，再把加载与卸载过程分别画出来，检查同一测点在两次记录中的变化。',
    '翼尖附近有一段没有测点。暂时把这段留空，另画一张插值后的曲线。两张图放在一起，便于辨认哪些部分有观测值可以核对。',
    '最后检查翼根弯矩。即使总载荷相同，各段载荷的作用位置也可能发生变化。把这两项分别列在记录中，便于回查。',
    '保留一组测点作为对照，先用其余记录估计分布，再对照这组测点的读数。误差较大的位置单独标在图上。',
    '下次试验前，先整理测点编号、记录时间和载荷方向。图上沿用相同的颜色与线型，方便逐项核对。',
  ]
  await page.keyboard.press('Control+End')
  for (const paragraph of paragraphs) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(paragraph)
  }
  await save(page)
  const header = page.getByRole('banner')
  const border = () => header.evaluate(node => getComputedStyle(node, '::after').borderBottomWidth)
  const initial = await header.boundingBox()
  await page.mouse.wheel(0, -100000)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await page.mouse.wheel(0, 8)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(8)
  await expect.poll(border).toBe('0px')
  await page.mouse.wheel(0, 1)
  await expect.poll(border).toBe('1px')
  await page.mouse.wheel(0, 320)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(260)
  expect(await header.boundingBox()).toEqual(initial)
  await capture(page, 'long-768')
  await page.mouse.wheel(0, -100000)
  await expect.poll(border).toBe('0px')
})
