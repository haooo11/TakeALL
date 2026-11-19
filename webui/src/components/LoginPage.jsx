import { useState } from 'react'
import { api, setToken } from '../api'

export default function LoginPage({ onLogin }) {
  const [mode, setMode] = useState('login')
  const [account, setAccount] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (!account.trim() || !password.trim()) {
      setErr('Please enter your account number and password.')
      return
    }
    setBusy(true)
    try {
      let data
      if (mode === 'register') {
        data = await api.register(account.trim(), password.trim(), name.trim() || undefined)
      } else {
        data = await api.login(account.trim(), password.trim())
      }
      setToken(data.token)
      const me = await api.me()
      onLogin(me)
    } catch (ex) {
      setErr(ex.status === 423 ? 'This account is locked. Please try again later.'
        : ex.status === 401 ? 'Incorrect account number or password.'
        : ex.status === 409 ? 'This account number is already registered.'
        : ex.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-icon">♻️</div>
      <h1>TakeALL</h1>
      <p className="muted">Book recycling · Rider pickup · Settle & certify</p>

      <form className="login-card" onSubmit={submit}>
        <label>Account number</label>
        <input autoFocus value={account} onChange={(e) => setAccount(e.target.value)}
               placeholder="0002" />

        {mode === 'register' && (
          <>
            <label>Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="(optional)" />
          </>
        )}

        <label>Password</label>
        <div className="password-field">
          <input type={showPassword ? 'text' : 'password'} value={password}
                 onChange={(e) => setPassword(e.target.value)} placeholder="••••••" />
          <button type="button" className="toggle-pwd"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}>
            {showPassword ? (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none"
                   stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none"
                   stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>

        {err && <div className="error">{err}</div>}
        <button type="submit" disabled={busy}>
          {busy ? 'Processing…' : mode === 'login' ? 'Log in' : 'Sign up'}
        </button>
      </form>

      <button className="link-btn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr('') }}>
        {mode === 'login' ? 'No account? Sign up' : 'Already have an account? Log in'}
      </button>

      <p className="hint">Demo accounts: Admin 0001 · Customer 0002 · Rider 0003 · Centre 0004 (password 123456; admin admin123)</p>
    </div>
  )
}