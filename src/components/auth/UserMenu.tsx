"use client"

import { useEffect, useRef, useState } from "react"
import { useAuth } from "./AuthProvider"
import { UserManagementModal } from "./UserManagementModal"

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M5 20c1.5-3 4.2-5 7-5s5.5 2 7 5" />
    </svg>
  )
}

export function UserMenu() {
  const { user, roleLabel, canManageUsers, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [manage, setManage] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener("mousedown", close)
    return () => window.removeEventListener("mousedown", close)
  }, [open])

  if (!user) return null

  return (
    <div className="user-menu" ref={root}>
      <button
        type="button"
        className="user-menu-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        title={`Signed in as ${user.fullName}`}
        onClick={() => setOpen((value) => !value)}
      >
        <UserIcon />
        <span className="user-menu-name">{user.fullName}</span>
      </button>
      {open ? (
        <div className="user-menu-dropdown" role="menu">
          <div className="user-menu-meta">
            <strong>{user.fullName}</strong>
            <span>{roleLabel}</span>
            <span className="user-menu-email">{user.email || user.username}</span>
          </div>
          <button type="button" role="menuitem" onClick={() => setOpen(false)}>
            Profile
          </button>
          {canManageUsers ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                setManage(true)
              }}
            >
              User Management
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="user-menu-logout"
            onClick={() => {
              setOpen(false)
              void logout()
            }}
          >
            Logout
          </button>
        </div>
      ) : null}
      {manage ? <UserManagementModal onClose={() => setManage(false)} /> : null}
    </div>
  )
}