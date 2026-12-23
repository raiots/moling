// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { applyPreferences, readPreferences, setTheme } from './preferences'

const root = document.documentElement

afterEach(() => {
  localStorage.removeItem('theme')
  localStorage.removeItem('focusEffect')
  delete root.dataset.theme
})

it('首次读取跟随系统，不写入浏览器偏好', () => {
  expect(readPreferences()).toEqual({ theme: 'system' })
  expect(localStorage.getItem('theme')).toBeNull()
})

it('非法主题回退至系统主题，忽略旧版聚焦效果', () => {
  localStorage.setItem('theme', 'auto')
  localStorage.setItem('focusEffect', 'dim')
  root.dataset.theme = 'dark'
  applyPreferences()
  expect(readPreferences()).toEqual({ theme: 'system' })
  expect(root.hasAttribute('data-theme')).toBe(false)
  expect(root.hasAttribute('data-focus-effect')).toBe(false)
})

it('恢复已有主题', () => {
  localStorage.setItem('theme', 'dark')
  applyPreferences()
  expect(root.dataset.theme).toBe('dark')
})

it('切换主题立即生效，跟随系统时移除主题属性', () => {
  for (const theme of ['dark', 'light', 'system'] as const) {
    setTheme(theme)
    expect(localStorage.getItem('theme')).toBe(theme)
    expect(root.dataset.theme).toBe(theme === 'system' ? undefined : theme)
    expect(readPreferences()).toEqual({ theme })
  }
})
