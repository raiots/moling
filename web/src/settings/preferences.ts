export type Theme = 'system' | 'light' | 'dark'
export type FocusEffect = 'blur' | 'dim'

export function readPreferences(): { theme: Theme; focusEffect: FocusEffect } {
  const theme = localStorage.getItem('theme')
  return {
    theme: theme === 'light' || theme === 'dark' ? theme : 'system',
    focusEffect: localStorage.getItem('focusEffect') === 'dim' ? 'dim' : 'blur',
  }
}

function applyTheme(theme: Theme) {
  const { dataset } = document.documentElement
  if (theme === 'system') delete dataset.theme
  else dataset.theme = theme
}

export function setTheme(value: Theme) {
  localStorage.setItem('theme', value)
  applyTheme(value)
}

export function setFocusEffect(value: FocusEffect) {
  localStorage.setItem('focusEffect', value)
  document.documentElement.dataset.focusEffect = value
}

export function applyPreferences() {
  const { theme, focusEffect } = readPreferences()
  applyTheme(theme)
  document.documentElement.dataset.focusEffect = focusEffect
}
