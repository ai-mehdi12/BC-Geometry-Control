import { DEFAULT_NAVIGATION, type NavigationState } from "./navigation-persistence"

export type NavAuthTransition = "restore-saved" | "reset-home" | "none"

/** Decide whether to restore saved tabs, open the homepage, or leave navigation unchanged after auth changes. */
export function navAuthTransition(previousUser: boolean | null, currentUser: boolean): NavAuthTransition {
  if (previousUser === null) return currentUser ? "restore-saved" : "reset-home"
  if (previousUser && !currentUser) return "reset-home"
  if (!previousUser && currentUser) return "reset-home"
  return "none"
}

export function navigationAfterTransition(
  transition: NavAuthTransition,
  saved: NavigationState | null,
): NavigationState {
  if (transition === "reset-home") return { ...DEFAULT_NAVIGATION }
  if (transition === "restore-saved" && saved) return saved
  return { ...DEFAULT_NAVIGATION }
}