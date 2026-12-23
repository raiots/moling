import { json, submit } from './client'

type Session = { authenticated: boolean; authRequired: boolean }
export type TokenRecord = {
  id: string
  name: string
  principalType: 'client' | 'agent'
  scope: 'read' | 'propose' | 'write'
  prefix: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export async function session(signal: AbortSignal): Promise<Session> {
  return json(await fetch('/api/auth/session', { signal }))
}

export async function login(password: string) {
  await json(await submit('/api/auth/login', 'POST', { password }))
}

export async function logout() {
  await json(await submit('/api/auth/logout', 'POST', {}))
}

export async function listTokens(signal: AbortSignal): Promise<TokenRecord[]> {
  return json(await fetch('/api/tokens', { signal }))
}

export async function createToken(name: string, scope: TokenRecord['scope']): Promise<{ token: string; record: TokenRecord }> {
  return json(await submit('/api/tokens', 'POST', { name, scope }))
}

export async function revokeToken(id: string) {
  await json(await submit('/api/tokens/' + encodeURIComponent(id) + '/revoke', 'POST', {}))
}
