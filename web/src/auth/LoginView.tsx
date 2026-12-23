import { useState, type FormEvent } from 'react'
import { login } from '../data/auth'
import { HttpError } from '../data/client'
import styles from './Login.module.css'

type Props = { onLogin: () => void }

export function LoginView({ onLogin }: Props) {
  return <main className={styles.login}><LoginForm onLogin={onLogin} /></main>
}

export function LoginForm({ onLogin, inline = false }: Props & { inline?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const password = String(new FormData(event.currentTarget).get('password'))
    setBusy(true)
    setError('')
    try {
      await login(password)
      onLogin()
    } catch (reason) {
      setError(reason instanceof HttpError && reason.status === 401 ? '密码错误，请重试' : '连接失败，请重试')
      setBusy(false)
    }
  }
  return <form onSubmit={submit} className={inline ? styles.inline : undefined}>
    {!inline && <h1>登录 Moling</h1>}
    <label>管理员密码
      <input name="password" type="password" autoComplete="current-password" required autoFocus={!inline} />
    </label>
    {error && <div role="alert">{error}</div>}
    <button disabled={busy}>{busy ? '正在登录…' : inline ? '重新登录' : '登录'}</button>
  </form>
}
