import { useEffect, useState, type FormEvent } from 'react'
import { createToken, listTokens, revokeToken, type TokenRecord } from '../data/auth'
import styles from './AccessTokens.module.css'

const scopes = { read: '只读', propose: '提议', write: '写入' }
type Scope = TokenRecord['scope']

function Secret({ token }: { token: string }) {
  const [message, setMessage] = useState('')
  const command = 'moling auth login --server ' + location.origin
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setMessage(label + '已复制')
    } catch {
      setMessage('请选中文字手动复制')
    }
  }
  return <section className={styles.secret} aria-label="新令牌">
    <strong>令牌明文仅显示一次，请妥善保存。</strong>
    <code aria-label="令牌明文">{token}</code>
    <button onClick={() => copy(token, '令牌')}>复制令牌</button>
    <p>运行以下命令后，按提示粘贴令牌。也可添加 <span>--token-stdin</span> 从文件或管道读取令牌。</p>
    <code aria-label="CLI 登录命令">{command}</code>
    <button onClick={() => copy(command, '命令')}>复制命令</button>
    <span role="status">{message}</span>
  </section>
}

function time(value: string) {
  return new Date(value).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false })
}

export function AccessTokens() {
  const [records, setRecords] = useState<TokenRecord[]>([])
  const [secret, setSecret] = useState<Awaited<ReturnType<typeof createToken>>>()
  const [scope, setScope] = useState<Scope>('read')
  const [name, setName] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    listTokens(controller.signal).then(setRecords).catch(() => {
      if (!controller.signal.aborted) setError('读取令牌失败，请重新打开设置')
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
    return () => controller.abort()
  }, [])

  async function create(event: FormEvent) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      const created = await createToken(name.trim(), scope)
      setSecret(created)
      setRecords(current => [...current, created.record])
      setName('')
      setScope('read')
      setPending('')
    } catch {
      setError('创建令牌失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(id: string) {
    setBusy(true)
    setError('')
    try {
      await revokeToken(id)
      if (secret?.record.id === id) setSecret(undefined)
      setPending('')
      setRecords(await listTokens(AbortSignal.timeout(15000)))
    } catch {
      setError('撤销或刷新失败，请重新打开设置核对')
    } finally {
      setBusy(false)
    }
  }

  return <section className={styles.tokens} aria-labelledby="tokens-heading">
    <h2 id="tokens-heading">访问令牌与 CLI 接入</h2>
    <form onSubmit={create}>
      <label>令牌名称
        <input maxLength={100} required value={name} onChange={e => setName(e.target.value)} placeholder="例如，润色助手" />
      </label>
      <div role="radiogroup" aria-label="Agent 权限" className={styles.scopes}>
        {Object.entries(scopes).map(([value, label]) => <label key={value}>
          <input type="radio" name="scope" value={value} checked={scope === value}
            onChange={() => setScope(value as Scope)} />
          {label} ({value})
        </label>)}
      </div>
      <button className={styles.create} disabled={busy || !name.trim()}>创建令牌</button>
      <p>新令牌用于 Agent 接入。即使授予写入权限，Agent 也无法直接修改人工原稿或目录。</p>
    </form>
    {error && <p role="alert">{error}</p>}
    {secret && <Secret key={secret.record.id} token={secret.token} />}
    <ul aria-label="访问令牌列表">
      {records.map(record => <li key={record.id}>
        <strong>{record.name}</strong> <code>{record.prefix}••••</code>
        <p>{record.principalType === 'agent' ? 'Agent' : '客户端'} · {scopes[record.scope]} · 创建于 {time(record.createdAt)}</p>
        <p>上次使用 {record.lastUsedAt ? time(record.lastUsedAt) : '尚未使用'}</p>
        {record.revokedAt ? <span>已撤销</span> : pending === record.id
          ? <><button disabled={busy} onClick={() => revoke(record.id)}>确认撤销</button>
            <button disabled={busy} onClick={() => setPending('')}>取消</button></>
          : <button disabled={busy} onClick={() => setPending(record.id)}>撤销</button>}
      </li>)}
    </ul>
  </section>
}
