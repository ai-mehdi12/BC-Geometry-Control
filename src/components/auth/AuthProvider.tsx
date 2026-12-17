"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import {
  canApproveBcBridge,
  canSetBcmVisibility,
  canApproveCasting,
  canCancelCasting,
  canCancelSurvey,
  canCreateProjects,
  canEditSurveyFields,
  canExport,
  canManageUsers,
  canMutateEngineering,
  canSubmitSurvey,
  engineeringReadOnly,
  isEngineeringViewOnly,
  isSurveyor,
  isViewer,
  showAnyExportUi,
  showEngineeringExportUi,
  showEngineeringMutationUi,
  showSurveyPanelExportUi,
  type ExportKind,
} from "@/lib/auth/permissions"
import type { UserRole } from "@/lib/auth/roles"
import { roleLabel } from "@/lib/auth/roles"
import { fetchSession, loginRequest, logoutRequest, type SessionUser } from "@/lib/auth/client"
import { clearNavigationState } from "@/lib/navigation-persistence"

type AuthContextValue = {
  user: SessionUser | null
  ready: boolean
  roleLabel: string
  engineeringReadOnly: boolean
  canMutateEngineering: boolean
  canCreateProjects: boolean
  canManageUsers: boolean
  canEditSurvey: boolean
  canSubmitSurvey: boolean
  canCancelSurvey: boolean
  canApproveCasting: boolean
  canApproveBcBridge: boolean
  canSetBcmVisibility: boolean
  canCancelCasting: boolean
  canExport: (kind: ExportKind) => boolean
  isViewer: boolean
  isSurveyor: boolean
  engineeringViewOnly: boolean
  showEngineeringActions: boolean
  showEngineeringExports: boolean
  showSurveyExports: boolean
  /** @deprecated Use showEngineeringExports or showSurveyExports */
  showExports: boolean
  login: (username: string, password: string) => Promise<{ ok: true } | { ok: false; message: string }>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [ready, setReady] = useState(false)

  const refresh = useCallback(async () => {
    const session = await fetchSession()
    setUser((previous) => {
      if (previous && !session) clearNavigationState()
      return session
    })
    setReady(true)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const login = useCallback(async (username: string, password: string) => {
    const result = await loginRequest(username, password)
    if (!result.ok) return result
    setUser(result.user)
    return { ok: true as const }
  }, [])

  const logout = useCallback(async () => {
    await logoutRequest()
    clearNavigationState()
    setUser(null)
  }, [])

  const role = user?.role

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      ready,
      roleLabel: role ? roleLabel(role) : "",
      engineeringReadOnly: role ? engineeringReadOnly(role) : true,
      canMutateEngineering: role ? canMutateEngineering(role) : false,
      canCreateProjects: role ? canCreateProjects(role) : false,
      canManageUsers: role ? canManageUsers(role) : false,
      canEditSurvey: role ? canEditSurveyFields(role) : false,
      canSubmitSurvey: role ? canSubmitSurvey(role) : false,
      canCancelSurvey: role ? canCancelSurvey(role) : false,
      canApproveCasting: role ? canApproveCasting(role) : false,
      canApproveBcBridge: role ? canApproveBcBridge(role) : false,
      canSetBcmVisibility: role ? canSetBcmVisibility(role) : false,
      canCancelCasting: role ? canCancelCasting(role) : false,
      canExport: (kind: ExportKind) => (role ? canExport(kind, role) : false),
      isViewer: role ? isViewer(role) : false,
      isSurveyor: role ? isSurveyor(role) : false,
      engineeringViewOnly: role ? isEngineeringViewOnly(role) : true,
      showEngineeringActions: role ? showEngineeringMutationUi(role) : false,
      showEngineeringExports: role ? showEngineeringExportUi(role) : false,
      showSurveyExports: role ? showSurveyPanelExportUi(role) : false,
      showExports: role ? showAnyExportUi(role) : false,
      login,
      logout,
      refresh,
    }),
    [login, logout, refresh, role, user, ready],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error("useAuth must be used inside AuthProvider.")
  return value
}

export type { UserRole }