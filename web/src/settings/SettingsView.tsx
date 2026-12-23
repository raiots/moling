import { useId, useState } from 'react'
import { readPreferences, setFocusEffect, setTheme } from './preferences'
import styles from './Settings.module.css'

type ChoiceProps<T extends string> = {
  label: string
  options: [T, string][]
  value: T
  onChange: (value: T) => void
  description?: string
}

function Choice<T extends string>({ label, options, value, onChange, description }: ChoiceProps<T>) {
  const id = useId()
  return <div className={styles.row}>
    <span id={id}>{label}</span>
    <div className={styles.options} role="radiogroup" aria-labelledby={id} aria-describedby={description}>
      {options.map(([key, text]) => <label key={key}>
        <input type="radio" name={id} value={key} checked={value === key} onChange={() => onChange(key)} />
        <span>{text}</span>
      </label>)}
    </div>
  </div>
}

export function SettingsView() {
  const [preferences, setPreferences] = useState(readPreferences)
  const effectHint = useId()
  return <section className={styles.settings} aria-label="设置">
    <h1>设置</h1>
    <h2>外观与阅读</h2>
    <Choice label="主题外观" options={[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']]}
      value={preferences.theme} onChange={theme => {
        setTheme(theme)
        setPreferences({ ...preferences, theme })
      }} />
    <Choice label="聚焦效果" options={[['blur', '虚化'], ['dim', '淡化']]} description={effectHint}
      value={preferences.focusEffect} onChange={focusEffect => {
        setFocusEffect(focusEffect)
        setPreferences({ ...preferences, focusEffect })
      }} />
    <p id={effectHint} className={styles.hint}>
      聚焦时，另一版文字会虚化 3 px，或淡化至 24% 不透明度。
      <span>系统已开启减少动态效果，当前使用淡化。</span>
    </p>
    <h2>MCP 与访问令牌</h2>
    <p>当前演示仅监听本机回环地址，未启用 MCP、身份认证和外部访问令牌。</p>
    <p className={styles.hint}>
      M1b 计划接入服务端统一授权。届时可在此配置 MCP 端点，生成或吊销访问令牌（API Token），并为每个令牌设置只读、提议或写入权限。
    </p>
  </section>
}
