"use client"

import { useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { USER_ROLES, roleLabel, type UserRole } from "@/lib/auth/roles"
import { validateNewPassword } from "@/lib/auth/password-policy"
import {
  createUserRequest,
  deactivateUserRequest,
  deleteUserRequest,
  listUsersRequest,
  resetPasswordRequest,
  type PublicUserRow,
  updateUserRequest,
} from "@/lib/auth/client"

type Mode = "list" | "add" | "edit" | "reset"

function formatDate(value: string | null) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

export function UserManagementModal({ onClose }: { onClose: () => void }) {
  const [portalReady, setPortalReady] = useState(false)
  const [users, setUsers] = useState<PublicUserRow[]>([])
  const [mode, setMode] = useState<Mode>("list")
  const [selected, setSelected] = useState<PublicUserRow | null>(null)
  const [message, setMessage] = useState("")
  const [username, setUsername] = useState("")
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<UserRole>("VIEWER")
  const [active, setActive] = useState(true)
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    const result = await listUsersRequest()
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setUsers(result.users)
  }, [])

  useEffect(() => {
    setPortalReady(true)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const openAdd = () => {
    setSelected(null)
    setUsername("")
    setFullName("")
    setEmail("")
    setRole("VIEWER")
    setActive(true)
    setPassword("")
    setMessage("")
    setMode("add")
  }

  const openEdit = (row: PublicUserRow) => {
    setSelected(row)
    setUsername(row.username)
    setFullName(row.fullName)
    setEmail(row.email)
    setRole(row.role)
    setActive(row.active)
    setPassword("")
    setMessage("")
    setMode("edit")
  }

  const openReset = (row: PublicUserRow) => {
    setSelected(row)
    setPassword("")
    setMessage("")
    setMode("reset")
  }

  const saveAdd = async () => {
    const passwordCheck = validateNewPassword(password.trim())
    if (!passwordCheck.ok) {
      setMessage(passwordCheck.message)
      return
    }
    setBusy(true)
    const result = await createUserRequest({ username, fullName, email, role, active, password })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    await reload()
    setMode("list")
  }

  const saveEdit = async () => {
    if (!selected) return
    setBusy(true)
    const result = await updateUserRequest(selected.id, { username, fullName, email, role, active })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    await reload()
    setMode("list")
  }

  const saveReset = async () => {
    if (!selected) return
    const passwordCheck = validateNewPassword(password.trim())
    if (!passwordCheck.ok) {
      setMessage(passwordCheck.message)
      return
    }
    setBusy(true)
    const result = await resetPasswordRequest(selected.id, password)
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMode("list")
    setMessage(`Password reset for ${selected.username}.`)
  }

  const deactivate = async (row: PublicUserRow) => {
    setBusy(true)
    const result = row.active ? await deactivateUserRequest(row.id) : await updateUserRequest(row.id, { active: true })
    setBusy(false)
    if ("message" in result && !result.ok) {
      setMessage(result.message)
      return
    }
    await reload()
  }

  const remove = async (row: PublicUserRow) => {
    if (!window.confirm(`Delete account ${row.username}? This cannot be undone.`)) return
    setBusy(true)
    const result = await deleteUserRequest(row.id)
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    await reload()
  }

  if (!portalReady) return null

  return createPortal(
    <div className="user-mgmt-backdrop" onClick={onClose}>
      <div className="user-mgmt-dialog" role="dialog" aria-modal="true" aria-labelledby="user-mgmt-title" onClick={(event) => event.stopPropagation()}>
        <header className="user-mgmt-header">
          <div>
            <h2 id="user-mgmt-title">User Management</h2>
            <p>Supervisor accounts only — server-backed users in <code>data/users.json</code>.</p>
          </div>
          <button type="button" className="user-mgmt-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        {mode === "list" ? (
          <>
            <div className="user-mgmt-toolbar">
              <button type="button" className="user-mgmt-primary" onClick={openAdd}>
                Add User
              </button>
            </div>
            {message ? <p className="user-mgmt-note">{message}</p> : null}
            <div className="user-mgmt-table-wrap">
              <table className="user-mgmt-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Full Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last Login</th>
                    <th>Login Count</th>
                    <th>Created Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((row) => (
                    <tr key={row.id} className={row.active ? "" : "user-mgmt-inactive"}>
                      <td>{row.username}</td>
                      <td>{row.fullName}</td>
                      <td>{row.email || "—"}</td>
                      <td>{roleLabel(row.role)}</td>
                      <td>{row.active ? "Active" : "Inactive"}</td>
                      <td>{formatDate(row.lastLogin)}</td>
                      <td>{row.loginCount}</td>
                      <td>{formatDate(row.createdAt)}</td>
                      <td className="user-mgmt-actions">
                        <button type="button" disabled={busy} onClick={() => openEdit(row)}>
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => openReset(row)}>
                          Reset Password
                        </button>
                        <button type="button" disabled={busy} onClick={() => { void deactivate(row) }}>
                          {row.active ? "Deactivate" : "Activate"}
                        </button>
                        <button type="button" disabled={busy} className="user-mgmt-danger" onClick={() => { void remove(row) }}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="user-mgmt-form">
            <h3>{mode === "add" ? "Add User" : mode === "edit" ? "Edit User" : "Reset Password"}</h3>
            {mode !== "reset" ? (
              <>
                <label>
                  Username
                  <input value={username} onChange={(event) => setUsername(event.target.value)} />
                </label>
                <label>
                  Full Name
                  <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
                <label>
                  Email
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
                </label>
                <label>
                  Role
                  <select value={role} onChange={(event) => setRole(event.target.value as UserRole)}>
                    {USER_ROLES.map((item) => (
                      <option key={item} value={item}>
                        {roleLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="user-mgmt-check">
                  <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
                  Active account
                </label>
              </>
            ) : null}
            {mode === "add" || mode === "reset" ? (
              <label>
                {mode === "reset" ? "New password" : "Initial password"}
                <input
                  type="password"
                  value={password}
                  minLength={4}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  aria-describedby="user-mgmt-password-hint"
                />
                <span id="user-mgmt-password-hint" className="user-mgmt-note">
                  Password must be at least 4 characters.
                </span>
              </label>
            ) : null}
            {message ? <p className="user-mgmt-error">{message}</p> : null}
            <div className="user-mgmt-form-actions">
              <button type="button" onClick={() => setMode("list")} disabled={busy}>
                Back
              </button>
              <button
                type="button"
                className="user-mgmt-primary"
                disabled={busy}
                onClick={() => {
                  if (mode === "add") void saveAdd()
                  else if (mode === "edit") void saveEdit()
                  else void saveReset()
                }}
              >
                {busy ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}