// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { applyPreferences, readPreferences, setFocusEffect, setTheme } from './preferences'

const root = document.documentElement

afterEach(() => {
  localStorage.removeItem('theme')
  localStorage.removeItem('focusEffect')
  delete root.dataset.theme
  delete root.dataset.focusEffect
})

it('首次读取使用系统主题和虚化，不写入浏览器偏好', () => {
  expect(readPreferences()).toEqual({ theme: 'system', focusEffect: 'blur' })
  expect(localStorage.getItem('theme')).toBeNull()
  expect(localStorage.getItem('focusEffect')).toBeNull()
})

it('两项偏好独立校验，非法值回退后清除页面上的旧效果', () => {
  localStorage.setItem('theme', 'auto')
  localStorage.setItem('focusEffect', 'dim')
  expect(readPreferences()).toEqual({ theme: 'system', focusEffect: 'dim' })
  localStorage.setItem('focusEffect', 'none')
  root.dataset.theme = 'dark'
  root.dataset.focusEffect = 'dim'
  applyPreferences()
  expect(root.hasAttribute('data-theme')).toBe(false)
  expect(root.dataset.focusEffect).toBe('blur')
})

it('恢复已有菜单保存的主题和聚焦效果', () => {
  localStorage.setItem('theme', 'dark')
  localStorage.setItem('focusEffect', 'dim')
  applyPreferences()
  expect(root.dataset.theme).toBe('dark')
  expect(root.dataset.focusEffect).toBe('dim')
})

it('切换主题立即生效，跟随系统时移除主题属性，保留聚焦效果', () => {
  setFocusEffect('dim')
  for (const theme of ['dark', 'light', 'system'] as const) {
    setTheme(theme)
    expect(localStorage.getItem('theme')).toBe(theme)
    expect(root.dataset.theme).toBe(theme === 'system' ? undefined : theme)
    expect(root.dataset.focusEffect).toBe('dim')
    expect(readPreferences()).toEqual({ theme, focusEffect: 'dim' })
  }
})

it('切换聚焦效果同时更新存储与根节点，保留主题', () => {
  setTheme('light')
  for (const focusEffect of ['dim', 'blur'] as const) {
    setFocusEffect(focusEffect)
    expect(localStorage.getItem('focusEffect')).toBe(focusEffect)
    expect(root.getAttribute('data-focus-effect')).toBe(focusEffect)
    expect(root.dataset.theme).toBe('light')
    expect(readPreferences()).toEqual({ theme: 'light', focusEffect })
  }
})
