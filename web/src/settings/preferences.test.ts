// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { applyPreferences, readPreferences, setTheme } from './preferences'

const root = document.documentElement

afterEach(() => {
  localStorage.removeItem('theme')
  localStorage.removeItem('focusEffect')
  delete root.dataset.theme
})

it('follows the system theme on first read without writing preferences', () => {
  expect(readPreferences()).toEqual({ theme: 'system' })
  expect(localStorage.getItem('theme')).toBeNull()
})

it('falls back to the system theme for invalid values and ignores legacy focus effects', () => {
  localStorage.setItem('theme', 'auto')
  localStorage.setItem('focusEffect', 'dim')
  root.dataset.theme = 'dark'
  applyPreferences()
  expect(readPreferences()).toEqual({ theme: 'system' })
  expect(root.hasAttribute('data-theme')).toBe(false)
  expect(root.hasAttribute('data-focus-effect')).toBe(false)
})

it('restores the saved theme', () => {
  localStorage.setItem('theme', 'dark')
  applyPreferences()
  expect(root.dataset.theme).toBe('dark')
})

it('applies theme changes immediately and removes the theme attribute in system mode', () => {
  for (const theme of ['dark', 'light', 'system'] as const) {
    setTheme(theme)
    expect(localStorage.getItem('theme')).toBe(theme)
    expect(root.dataset.theme).toBe(theme === 'system' ? undefined : theme)
    expect(readPreferences()).toEqual({ theme })
  }
})
