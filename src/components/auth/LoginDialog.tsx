"use client"

import { useState } from "react"
import { useAuth } from "./AuthProvider"

export function LoginDialog() {
  const { login } = useAuth()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage("")
    const result = await login(username, password)
    setBusy(false)
    if (!result.ok) setMessage(result.message)
  }

  return (
    <div className="auth-login-backdrop">
      <div className="auth-login-card" role="dialog" aria-modal="true" aria-labelledby="auth-login-title">
        <h1 id="auth-login-title">BC Geometry Control</h1>
        <p className="auth-login-lead">Sign in with your assigned ENVICO account.</p>
        <form className="auth-login-form" onSubmit={submit}>
          <label>
            Username
            <input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {message ? <p className="auth-login-error">{message}</p> : null}
          <button type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="auth-login-foot">Accounts and roles are stored on the server under <code>data/users.json</code>.</p>
      </div>
    </div>
  )
}