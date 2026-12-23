import { useState } from 'react'
import { readPreferences, setTheme } from './preferences'
import styles from './Settings.module.css'

const themes = [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const

export function SettingsView() {
  const [preferences, setPreferences] = useState(readPreferences)
  return <section className={styles.settings} aria-label="设置">
    <h1>设置</h1>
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
    <h2>MCP 与访问令牌</h2>
    <p>当前演示仅监听本机回环地址，未启用 MCP、身份认证和外部访问令牌。</p>
    <p className={styles.hint}>
      M1b 计划接入服务端统一授权。届时可在此配置 MCP 端点，生成或吊销访问令牌（API Token），并为每个令牌设置只读、提议或写入权限。
    </p>
  </section>
}
