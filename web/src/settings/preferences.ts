export type Theme = 'system' | 'light' | 'dark'

export function readPreferences(): { theme: Theme } {
  const theme = localStorage.getItem('theme')
  return { theme: theme === 'light' || theme === 'dark' ? theme : 'system' }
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

export function applyPreferences() {
  applyTheme(readPreferences().theme)
}
