import { useState } from 'react'
import type { FormEvent } from 'react'
import { signIn, signUp } from '../../auth/auth.ts'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  function validate(): string | null {
    if (!email.trim()) return 'Please enter your email.'
    if (!password) return 'Please enter your password.'
    return null
  }

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const msg = validate()
    if (msg) {
      setError(msg)
      setInfo('')
      return
    }
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await signIn(email.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateAccount() {
    if (busy) return
    const msg = validate()
    if (msg) {
      setError(msg)
      setInfo('')
      return
    }
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await signUp(email.trim(), password)
      setInfo('Check your email to confirm your account.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app-shell">
      <main className="app-main">
        <Card title="Our Agro">
          <form className="stack" onSubmit={handleLogin} noValidate>
            <Input
              label="Email"
              name="email"
              type="email"
              value={email}
              onChange={setEmail}
            />
            <Input
              label="Password"
              name="password"
              type="password"
              value={password}
              onChange={setPassword}
            />
            {error && <p className="tone-expense" role="alert">{error}</p>}
            {info && <p className="tone-income" role="status">{info}</p>}
            <Button type="submit" variant="primary">
              {busy ? 'Please wait...' : 'Login'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={handleCreateAccount}
            >
              Create account
            </Button>
          </form>
        </Card>
      </main>
    </div>
  )
}
