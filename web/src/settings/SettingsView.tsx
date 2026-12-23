import { useState } from 'react'
import { readPreferences, setTheme } from './preferences'
import { logout } from '../data/auth'
import { AccessTokens } from './AccessTokens'
import styles from './Settings.module.css'

const themes = [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const

export function SettingsView({ onLogout }: { onLogout?: () => void }) {
  const [error, setError] = useState('')
  const [preferences, setPreferences] = useState(readPreferences)
  return <section className={styles.settings} aria-label="设置">
    <div className={styles.heading}>
      <h1>设置</h1>
      {onLogout && <button onClick={() => logout().then(onLogout).catch(() => setError('退出失败，请重试'))}>退出登录</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    <h2 id="theme-heading">主题外观</h2>
    <div className={styles.options} role="radiogroup" aria-labelledby="theme-heading">
      {themes.map(([theme, label]) => <label key={theme}>
        <input type="radio" name="theme" value={theme} checked={preferences.theme === theme} onChange={() => {
          setTheme(theme)
          setPreferences({ theme })
        }} />
        <span>{label}</span>
      </label>)}
    </div>
    <AccessTokens />
  </section>
}
