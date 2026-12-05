"use client"

import { useState, type FormEvent } from "react"
import { useAuth } from "./AuthProvider"

function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {hidden ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
          <path d="M6.7 6.7C4.6 8.3 3 10.5 2 12c1.5 2.5 5 6 10 6 1.8 0 3.4-.4 4.8-1.1" />
          <path d="M14.1 9.9c.3.6.4 1.2.4 1.9 0 2.2-1.8 4-4 4-.7 0-1.3-.1-1.9-.4" />
        </>
      ) : (
        <>
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  )
}

export function HomeLoginPanel() {
  const { login } = useAuth()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage("")
    const result = await login(username, password)
    setBusy(false)
    if (!result.ok) setMessage(result.message)
  }

  return (
    <aside id="home-login-panel" className="home-login-panel" aria-labelledby="home-login-title">
      <div className="home-login-card">
        <h2 id="home-login-title">Sign in</h2>
        <p className="home-login-lead">Use your assigned ENVICO account to access project data and engineering tools.</p>
        <form className="home-login-form" onSubmit={submit}>
          <label htmlFor="login-username">
            Username
            <input
              id="login-username"
              name="username"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label htmlFor="login-password">
            Password
            <span className="home-login-password-row">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="home-login-password-toggle"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                <EyeIcon hidden={showPassword} />
              </button>
            </span>
          </label>
          {message ? <p className="home-login-error" role="alert">{message}</p> : null}
          <button type="submit" className="home-login-submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    </aside>
  )
}

export function focusHomeLogin() {
  if (typeof document === "undefined") return
  document.getElementById("home-login-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  window.setTimeout(() => document.getElementById("login-username")?.focus(), 200)
}