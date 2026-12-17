"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { drawPlan, drawProfile, drawSegmentPlan, drawSpanPlan, drawSpanProfile } from "@/lib/canvas/draw"
import { importDxf } from "@/lib/geometry/dxf"
import { importDwg } from "@/lib/geometry/dwg"
import { controlLayoutForGroup } from "@/lib/control-layout"
import { ftSequenceWriteBlock } from "@/lib/ft-segment-status"
import { readReferences, referenceAssignmentErrors, remapReferencesAfterDelete, SEGMENT_TABLE_COLUMNS } from "@/lib/geometry/casting-reference"
import { displayedFinalLabel, groupEndGap, methodBLocalX, nodeStorageId } from "@/lib/geometry/method-b"
import { bcmFrame } from "@/lib/geometry/segment"
import {
  type AppState,
  type HPoint,
  type SegmentGroup,
  type SegmentRow,
  absorbApproved,
  alignmentChanged,
  applyProject,
  applySaved,
  bcmKeyForIndex,
  boundsOf,
  fmt,
  freshState,
  infoChanged,
  createSharedProject,
  listDownstreamScopes,
  listSharedProjects,
  loadProject,
  loadSharedSnapshot,
  loadStored,
  openSharedProject,
  projectSavedAt,
  persist,
  picture,
  projectHasUnsavedEdits,
  publishApproved,
  saveBcBridgeDecision,
  saveBcmVisibility,
  projectStorageKey,
  readNumber,
  segmentChanged,
  spanChanged,
  constructionDeflectionChanged,
  withControlLineGroup,
  ACTIVE_ID_KEY,
  ACTIVE_KEY,
  STORAGE_KEY,
} from "@/lib/model"
import {
  deflectionGroupForState,
  deflectionReviewMessage,
  methodBDeflectionReference,
  setDeflectionGroup,
} from "@/lib/construction-deflection"
import { buildControlLineTable, controlLineChanged, controlLineGroupsEqual, withControlLineSurveyStage } from "@/lib/control-line"
import {
  downloadSegmentPlan,
  segmentPlanDxf,
  segmentPlanExportBlock,
  segmentPlanHasGeometry,
  segmentPlanInputsDiffer,
} from "@/lib/cad/segment-plan-dxf"
import { CanvasFrame, type CanvasHandle } from "./CanvasFrame"
import { ConstructionDeflectionTable } from "./ConstructionDeflectionTable"
import { ControlLineGraph } from "./ControlLineGraph"
import { ControlLineTable } from "./ControlLineTable"
import { CASTING_TAB_LABELS, MAIN_MENU_LABELS, PREPARATION_TAB_LABELS, SURVEY_TAB_LABELS } from "@/lib/navigation"
import { navigationAfterTransition, navAuthTransition } from "@/lib/auth-home-navigation"
import { readNavigationState, writeNavigationState } from "@/lib/navigation-persistence"
import { cancelSurveysForNodes, surveyChanged, type SurveyState } from "@/lib/survey-submission"
import { formTravellerChanged, type FtState } from "@/lib/form-traveller"
import { formTravellerChangeBlocked, lostActiveCastingApprovals, type CastingApprovalState } from "@/lib/casting-approval"
import { settingOutChanged } from "@/lib/setting-out"
import {
  activeBcBridgeApproval,
  controlLineReadyForApproval,
  downstreamWriteBlock,
  SAVE_BEFORE_BC_BRIDGE,
  type DownstreamScope,
} from "@/lib/bc-bridge-approval"
import { isBcmHidden } from "@/lib/bcm-visibility"
import { bcmLabelsFor, downstreamScopeNotice, packagesFor, projectNames, scopeNotice } from "@/lib/project-scope"
import { ProjectBar, type ProjectCatalogItem } from "./ProjectBar"
import { ErectionSheetPanel } from "./ErectionSheetPanel"
import { FormTravellerPanel } from "./FormTravellerPanel"
import { SurveySubmissionPanel } from "./SurveySubmissionPanel"
import { SegmentElevation } from "./SegmentElevation"
import { SettingOutPanel } from "./SettingOutPanel"
import { focusHomeLogin, HomeLoginPanel } from "@/components/auth/HomeLoginPanel"
import { useAuth } from "@/components/auth/AuthProvider"
import { UserMenu } from "@/components/auth/UserMenu"
import { guardExport } from "@/lib/auth/export-guard"
import { NumberCell, TextCell } from "./NumberCell"

type Tab = "information" | "alignment" | "span" | "segment" | "deflection" | "control"
type CastingTab = "setting-out" | "erection" | "form-traveller"

type CastingTabIconName = "map-pin" | "chart" | "settings"

const CASTING_TABS: { id: CastingTab; label: (typeof CASTING_TAB_LABELS)[number]; icon: CastingTabIconName }[] = [
  { id: "setting-out", label: CASTING_TAB_LABELS[0], icon: "map-pin" },
  { id: "erection", label: CASTING_TAB_LABELS[1], icon: "chart" },
  { id: "form-traveller", label: CASTING_TAB_LABELS[2], icon: "settings" },
]

type PreparationTabIconName = "info" | "route" | "ruler" | "layers" | "chart" | "activity"

const PREPARATION_TABS: { id: Tab; label: (typeof PREPARATION_TAB_LABELS)[number]; icon: PreparationTabIconName }[] = [
  { id: "information", label: PREPARATION_TAB_LABELS[0], icon: "info" },
  { id: "alignment", label: PREPARATION_TAB_LABELS[1], icon: "route" },
  { id: "span", label: PREPARATION_TAB_LABELS[2], icon: "ruler" },
  { id: "segment", label: PREPARATION_TAB_LABELS[3], icon: "layers" },
  { id: "deflection", label: PREPARATION_TAB_LABELS[4], icon: "chart" },
  { id: "control", label: PREPARATION_TAB_LABELS[5], icon: "activity" },
]
type FitKey = "alignment" | "span" | "segment"
type MainMenu = "geometry" | "preparation" | "data-manager" | "casting" | "cast-survey"

function nextSegmentLabel(segments: SegmentRow[]) {
  const used = new Set(segments.map((segment) => segment.label))
  let number = segments.length + 1
  let label = `S${String(number).padStart(2, "0")}`
  while (used.has(label)) {
    number += 1
    label = `S${String(number).padStart(2, "0")}`
  }
  return label
}

function spanProfileBounds(state: AppState, view: ReturnType<typeof picture>) {
  const kms = view.spanLayout.piers.map((pier: { km: number }) => pier.km).filter(Number.isFinite)
  const minKm = kms.length ? Math.min(...kms) : state.span.ip1
  const maxKm = kms.length ? Math.max(...kms) : minKm + 1
  const samples = (view.appliedProfile?.samples || [])
    .filter((sample: { station: number }) => {
      const km = state.span.ip1 + sample.station
      return km >= minKm - 1e-6 && km <= maxKm + 1e-6
    })
    .map((sample: { station: number; level: number }) => ({ x: state.span.ip1 + sample.station, y: sample.level }))
  const marks = view.spanLayout.piers
    .filter((pier: { level: number }) => Number.isFinite(pier.level))
    .map((pier: { km: number; level: number }) => ({ x: pier.km, y: pier.level }))
  const ends = [
    { x: minKm, y: marks[0]?.y ?? samples[0]?.y ?? 0 },
    { x: maxKm, y: marks[0]?.y ?? samples[0]?.y ?? 0 },
  ]
  return boundsOf([...samples, ...marks, ...ends], 1)
}

function segmentPlanBounds(layout: { segments?: Array<{ outline?: Array<{ east?: { x?: number; y?: number } | null; west?: { x?: number; y?: number } | null; center?: { x?: number; y?: number } | null } | null> }>; piers?: Array<{ x?: number | null; y?: number | null }> }) {
  const points: Array<{ x?: number; y?: number }> = []
  for (const segment of layout.segments || []) {
    for (const sample of segment.outline || []) {
      if (sample?.east) points.push(sample.east)
      if (sample?.west) points.push(sample.west)
      if (sample?.center) points.push(sample.center)
    }
  }
  for (const pier of layout.piers || []) {
    if (pier.x != null && pier.y != null) points.push({ x: pier.x, y: pier.y })
  }
  return boundsOf(points, 20)
}

function revertPoints(state: AppState): AppState {
  const length = picture(state).geom.length
  const count = state.horizontal.length
  const arcMeta = state.horizontal.map((point) => ({
    r: point.r || 0,
    cx: point.cx || 0,
    cy: point.cy || 0,
    sweep: -(point.sweep || 0),
  }))
  const horizontal = [...state.horizontal].reverse().map((point, i) => {
    const next = { ...point }
    const entry = next.l1
    next.l1 = next.l2 || 0
    next.l2 = entry || 0
    const source = i > 0 ? arcMeta[count - i] : null
    if (source?.sweep) {
      next.r = source.r
      next.cx = source.cx
      next.cy = source.cy
      next.sweep = source.sweep
    } else if (next.sweep) {
      next.r = 0
      next.cx = 0
      next.cy = 0
      next.sweep = 0
    }
    return next
  })
  let vertical = state.vertical
  if (length > 0 && vertical.length) {
    vertical = [...vertical].reverse().map((point) => ({
      ...point,
      station: Math.round((length - point.station) * 10000) / 10000,
    }))
  }
  return { ...state, horizontal, vertical, importWarnings: ["Direction reversed. Stations are measured from the new start."] }
}

function layoutForGroup(state: AppState, groupIndex: number) {
  return controlLayoutForGroup(state, groupIndex).layout
}

function PreparationTabIcon({ name }: { name: PreparationTabIconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === "info" ? (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 10.5v6" />
          <path d="M12 8.2h.01" />
        </>
      ) : null}
      {name === "route" ? (
        <>
          <path d="M5 17c3.5-6 5.5-8 9.5-6s5 8 4.5 9" />
          <circle cx="5" cy="17" r="1.6" />
          <circle cx="19" cy="20" r="1.6" />
        </>
      ) : null}
      {name === "ruler" ? (
        <>
          <path d="M4 7.5h16v9H4z" />
          <path d="M7 10v4M10 10v4M13 10v4M16 10v4" />
        </>
      ) : null}
      {name === "layers" ? (
        <>
          <path d="M5 8.5l7-3.5 7 3.5-7 3.5z" />
          <path d="M5 14l7 3.5 7-3.5" />
        </>
      ) : null}
      {name === "chart" ? (
        <>
          <path d="M4 19V5" />
          <path d="M4 19h16" />
          <path d="M8 16v-5" />
          <path d="M12 16V9" />
          <path d="M16 16v-3" />
        </>
      ) : null}
      {name === "activity" ? (
        <>
          <path d="M4 14l3.2-6 2.8 10 3.6-14 4 16 3.4-12" />
        </>
      ) : null}
    </svg>
  )
}

function CastingTabIcon({ name }: { name: CastingTabIconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === "map-pin" ? (
        <>
          <path d="M12 21s6-5.2 6-11a6 6 0 1 0-12 0c0 5.8 6 11 6 11z" />
          <circle cx="12" cy="10" r="2.2" />
        </>
      ) : null}
      {name === "chart" ? (
        <>
          <path d="M4 19V5" />
          <path d="M4 19h16" />
          <path d="M8 16v-5" />
          <path d="M12 16V9" />
          <path d="M16 16v-3" />
        </>
      ) : null}
      {name === "settings" ? (
        <>
          <circle cx="12" cy="12" r="2.8" />
          <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21" />
          <path d="M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6" />
        </>
      ) : null}
    </svg>
  )
}

function MenuIcon({ name }: { name: "bridge" | "data" | "prep" | "cast" | "survey" }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === "bridge" ? (
        <>
          <path d="M3 9h18" />
          <path d="M5 9v8M19 9v8" />
          <path d="M8 17v-4M12 17v-5M16 17v-4" />
          <path d="M5 12c2.2 3.4 4.5 3.4 7 3.4s4.8 0 7-3.4" />
        </>
      ) : null}
      {name === "data" ? (
        <>
          <ellipse cx="12" cy="6.5" rx="7" ry="2.6" />
          <path d="M5 6.5v5.2c0 1.5 3.1 2.6 7 2.6s7-1.1 7-2.6V6.5" />
          <path d="M5 11.7v5.2c0 1.5 3.1 2.6 7 2.6s7-1.1 7-2.6v-5.2" />
        </>
      ) : null}
      {name === "prep" ? (
        <>
          <rect x="7" y="4.5" width="10" height="15" rx="1.4" />
          <path d="M9 4.5h6v2.4H9z" />
          <path d="M9.5 11h5M9.5 14h5M9.5 17h3.2" />
        </>
      ) : null}
      {name === "cast" ? (
        <>
          <circle cx="12" cy="12" r="7.2" />
          <circle cx="12" cy="12" r="2.4" />
          <path d="M12 3.2v2.6M12 18.2v2.6M3.2 12h2.6M18.2 12h2.6" />
        </>
      ) : null}
      {name === "survey" ? (
        <>
          <circle cx="12" cy="4.2" r="1.7" />
          <path d="M12 5.8v4.4" />
          <path d="M7.5 10.2h9" />
          <path d="M12 10.2L5.5 20.5" />
          <path d="M12 10.2L18.5 20.5" />
          <path d="M12 10.2V20.5" />
        </>
      ) : null}
    </svg>
  )
}

export function GeometryApp() {
  const auth = useAuth()
  const [state, setState] = useState<AppState | null>(null)
  const [approved, setApproved] = useState<AppState | null>(null)
  const [remoteNote, setRemoteNote] = useState("")
  const [catalog, setCatalog] = useState<ProjectCatalogItem[]>([])
  const [catalogReady, setCatalogReady] = useState(false)
  const [bridgeScopes, setBridgeScopes] = useState<DownstreamScope[]>([])
  const [scopesReady, setScopesReady] = useState(false)
  const [bcBridgePrompt, setBcBridgePrompt] = useState<null | "approve" | "revoke">(null)
  const [visibilityPrompt, setVisibilityPrompt] = useState<null | "hide" | "restore">(null)
  const [bcBridgeNote, setBcBridgeNote] = useState("")
  const pendingBridge = useRef<{ bcmKey: string; bcmLabel: string } | null>(null)
  const [scopeProject, setScopeProject] = useState("")
  const [scopePackage, setScopePackage] = useState("")
  const [scopeBcm, setScopeBcm] = useState<number | null>(null)
  const [pendingId, setPendingId] = useState("")
  const [openDialog, setOpenDialog] = useState(false)
  const [createDialog, setCreateDialog] = useState(false)
  const [confirmSwitch, setConfirmSwitch] = useState(false)
  const [createName, setCreateName] = useState("")
  const [createPackage, setCreatePackage] = useState("")
  const [dialogNote, setDialogNote] = useState("")
  const pendingSwitch = useRef<(() => void) | null>(null)
  const hadUserRef = useRef<boolean | null>(null)
  const [navReady, setNavReady] = useState(false)
  const [mainMenu, setMainMenu] = useState<MainMenu>("geometry")
  const [tab, setTab] = useState<Tab>("alignment")
  const [castingTab, setCastingTab] = useState<CastingTab>("setting-out")
  const [mode, setMode] = useState("ip")
  const [legend, setLegend] = useState("Red profile · blue level, station, and transition line")
  const [paint, setPaint] = useState(0)
  const planRef = useRef<CanvasHandle>(null)
  const profileRef = useRef<CanvasHandle>(null)
  const spanPlanRef = useRef<CanvasHandle>(null)
  const spanProfileRef = useRef<CanvasHandle>(null)
  const segmentPlanRef = useRef<CanvasHandle>(null)
  const fit = useRef<Record<FitKey, boolean>>({ alignment: true, span: false, segment: false })
  const fileRef = useRef<HTMLInputElement>(null)
  const stateRef = useRef(state)
  const approvedRef = useRef<AppState | null>(null)
  const savedAtRef = useRef("")
  stateRef.current = state
  approvedRef.current = approved

  useEffect(() => {
    if (!auth.ready) return
    const hasUser = Boolean(auth.user)
    const transition = navAuthTransition(hadUserRef.current, hasUser)
    const nextNav = navigationAfterTransition(transition, readNavigationState())
    if (transition === "reset-home") {
      setMainMenu("geometry")
      setTab(nextNav.preparationTab)
      setCastingTab(nextNav.castingTab)
      writeNavigationState(nextNav)
      if (hadUserRef.current === true && !hasUser) {
        setState(null)
        setApproved(null)
        setCatalog([])
        setCatalogReady(false)
        setScopeProject("")
        setScopePackage("")
        setScopeBcm(null)
        setRemoteNote("")
      }
    } else if (transition === "restore-saved") {
      setMainMenu(nextNav.mainMenu)
      setTab(nextNav.preparationTab)
      setCastingTab(nextNav.castingTab)
    }
    hadUserRef.current = hasUser
    setNavReady(true)
  }, [auth.ready, auth.user])

  useEffect(() => {
    if (!navReady || !auth.user) return
    writeNavigationState({ mainMenu, preparationTab: tab, castingTab })
  }, [navReady, auth.user, mainMenu, tab, castingTab])

  const takeShared = (incoming: AppState, savedAt: string) => {
    const current = stateRef.current
    const previous = approvedRef.current
    savedAtRef.current = savedAt
    persist(incoming)
    const saved = structuredClone(incoming)
    approvedRef.current = saved
    setApproved(saved)
    if (!current || !previous) {
      setState(structuredClone(incoming))
      setRemoteNote("")
      return
    }
    const absorbed = absorbApproved(current, previous, incoming)
    setState(absorbed.draft)
    setRemoteNote(absorbed.held.length ? `Newer approved data is available for ${absorbed.held.join(", ")}. Your unsaved edits were kept.` : "")
    fit.current = { alignment: true, span: true, segment: true }
    setPaint((count) => count + 1)
  }

  useEffect(() => {
    if (!auth.ready || !auth.user) return
    let cancel = false
    loadSharedSnapshot().then(async (snapshot) => {
      const loaded = snapshot?.state ?? (await loadProject())
      if (cancel) return
      if (snapshot) {
        savedAtRef.current = snapshot.savedAt
        persist(loaded)
      }
      const saved = structuredClone(loaded)
      approvedRef.current = saved
      setApproved(saved)
      setState(structuredClone(loaded))
      const openedLabels = bcmLabelsFor(loaded)
      setScopeProject(loaded.info.projectName || "")
      setScopePackage(loaded.info.packageName || "")
      setScopeBcm(openedLabels.length ? Math.min(loaded.settingOut?.group || loaded.surveys?.group || 0, openedLabels.length - 1) : null)
    })
    void listSharedProjects().then((projects) => {
      if (cancel) return
      setCatalog(projects)
      setCatalogReady(true)
    })
    void listDownstreamScopes().then((scopes) => {
      if (cancel) return
      setBridgeScopes(scopes)
      setScopesReady(true)
    })
    return () => {
      cancel = true
    }
  }, [auth.ready, auth.user])

  useEffect(() => {
    if (mainMenu !== "casting" && mainMenu !== "cast-survey") return
    if (!scopesReady || !approved || scopeBcm == null) return
    const key = bcmKeyForIndex(picture(approved).laid.piers, scopeBcm)
    const allowed = Boolean(key && bridgeScopes.some((scope) => scope.projectId === approved.projectId && scope.bcmKey === key))
    if (!allowed) setScopeBcm(null)
  }, [mainMenu, scopesReady, approved, scopeBcm, bridgeScopes])

  useEffect(() => {
    if (!auth.user) return
    const pull = () => {
      const openId = approvedRef.current?.projectId
      if (!openId) return
      void projectSavedAt(openId).then((savedAt) => {
        if (!savedAt || savedAt === savedAtRef.current) return
        return openSharedProject(openId).then((loaded) => {
          if (!loaded || loaded.savedAt === savedAtRef.current) return
          if (approvedRef.current?.projectId !== openId) return
          takeShared(loaded.state, loaded.savedAt)
        })
      })
    }
    window.addEventListener("focus", pull)
    return () => window.removeEventListener("focus", pull)
  }, [auth.user])

  useEffect(() => {
    if (!auth.user) return
    const onStorage = (event: StorageEvent) => {
      const current = stateRef.current
      const saved = approvedRef.current
      if (!current || !saved || !event.key) return
      const watched = new Set([
        ACTIVE_KEY,
        ACTIVE_ID_KEY,
        STORAGE_KEY,
        projectStorageKey(saved.info.projectName),
        saved.projectId ? projectStorageKey(`id:${saved.projectId}`) : "",
      ])
      if (!watched.has(event.key)) return
      const incoming = loadStored()
      if (!incoming) return
      const absorbed = absorbApproved(current, saved, incoming)
      approvedRef.current = incoming
      setApproved(structuredClone(incoming))
      setState(absorbed.draft)
      setRemoteNote(absorbed.held.length ? `Newer approved data is available for ${absorbed.held.join(", ")}. Your unsaved edits were kept.` : "")
      fit.current = { alignment: true, span: true, segment: true }
      setPaint((n) => n + 1)
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [auth.user])

  useEffect(() => {
    const current = approvedRef.current
    if (!current) return
    const view = picture(current)
    if (mainMenu !== "preparation") return
    if (tab === "alignment") {
      if (fit.current.alignment) {
        planRef.current?.fit(boundsOf([...view.geom.polyline, ...view.geom.markers], 20))
        const samples = view.profile.samples.map((p: { station: number; level: number }) => ({ x: p.station, y: p.level }))
        const pvis = current.vertical.map((p) => ({ x: p.station, y: p.level }))
        profileRef.current?.fit(boundsOf([...samples, ...pvis], 1))
        fit.current.alignment = false
      }
      planRef.current?.draw()
      profileRef.current?.draw()
      const scales = profileRef.current?.scales() ?? { x: 1, y: 1 }
      const ratio = scales.x > 0 ? Math.max(1, Math.round(scales.y / scales.x)) : 20
      const next = `Red profile · vertical scale ×${ratio} · blue transition line at each PVI`
      setLegend((prev) => (prev === next ? prev : next))
    } else if (tab === "span") {
      if (fit.current.span && current.applied) {
        const placed = view.spanLayout.piers.filter((pier: { x: number }) => Number.isFinite(pier.x))
        spanPlanRef.current?.fit(boundsOf([...(view.appliedGeom?.polyline || []), ...placed], 20))
        spanProfileRef.current?.fit(spanProfileBounds(current, view))
        fit.current.span = false
      }
      spanPlanRef.current?.draw()
      spanProfileRef.current?.draw()
    } else if (tab === "segment") {
      const selectedIndex = stateRef.current?.segment.group ?? current.segment.group
      const methodB = layoutForGroup(current, selectedIndex)
      if (fit.current.segment) {
        segmentPlanRef.current?.fit(segmentPlanBounds(methodB))
        fit.current.segment = false
      }
      segmentPlanRef.current?.draw()
    }
  }, [approved, mainMenu, tab, paint, state?.segment.group])

  const geometry = useMemo(() => {
    if (!state || !approved) return null
    const view = picture(approved)
    const form = picture(state)
    const methodBApproved = layoutForGroup(approved, form.groupIndex)
    const deflectionGroupIndex = state.constructionDeflection?.group ?? state.segment.group ?? 0
    const deflectionView = picture({ ...approved, segment: { ...approved.segment, group: deflectionGroupIndex } })
    const deflectionReference = methodBDeflectionReference(approved, deflectionGroupIndex)
    const deflectionColumns = deflectionReference.labels
    const deflectionReview = deflectionReviewMessage(
      state.constructionDeflection?.byGroup[String(deflectionGroupIndex)],
      deflectionColumns,
      deflectionReference.ids,
      deflectionReference.legacyFinalLabel,
    )
    const deflectionGroup = deflectionGroupForState(
      { ...state, constructionDeflection: { ...state.constructionDeflection, group: deflectionGroupIndex } },
      deflectionColumns,
      deflectionReference.ids,
      deflectionReference.legacyFinalLabel,
    )
    const controlGroupIndex = state.controlLine?.group ?? state.segment.group ?? 0
    const controlReference = methodBDeflectionReference(approved, controlGroupIndex)
    const controlView = picture({ ...approved, segment: { ...approved.segment, group: controlGroupIndex } })
    const controlDeflection = deflectionGroupForState(
      { ...approved, constructionDeflection: { ...approved.constructionDeflection, group: controlGroupIndex } },
      controlReference.labels,
      controlReference.ids,
      controlReference.legacyFinalLabel,
    )
    const controlTable = buildControlLineTable({
      labels: controlReference.labels,
      ids: controlReference.ids,
      localX: controlReference.localX,
      elevations: controlReference.elevations,
      nodeNumbers: controlDeflection.nodes.map((node) => node.nodeNumber),
      stages: controlDeflection.stages.map((stage) => ({ name: stage.name, deflections: stage.deflections })),
      draftGroup: state.controlLine?.byGroup?.[controlReference.bcmKey],
      approvedGroup: approved.controlLine?.byGroup?.[controlReference.bcmKey],
    })
    const controlLayout = layoutForGroup(approved, controlGroupIndex)
    const controlCamberPreview = !controlLineGroupsEqual(
      state.controlLine?.byGroup?.[controlReference.bcmKey],
      approved.controlLine?.byGroup?.[controlReference.bcmKey],
    )
    return {
      view,
      form,
      methodBApproved,
      deflectionGroupIndex,
      deflectionView,
      deflectionReference,
      deflectionColumns,
      deflectionReview,
      deflectionGroup,
      controlGroupIndex,
      controlReference,
      controlView,
      controlTable,
      controlLayout,
      controlCamberPreview,
    }
  }, [state, approved])

  if (!auth.ready) return <div id="app" style={{ visibility: "hidden" }} aria-busy="true" />

  if (!auth.user) {
    const requireAuth = () => {
      setMainMenu("geometry")
      focusHomeLogin()
    }
    return (
      <div id="app" className="guest-mode" style={navReady ? undefined : { visibility: "hidden" }}>
        <header className="menubar">
          <div className="menubar-tabs">
            <button className="menu active" type="button" onClick={() => setMainMenu("geometry")}>
              <MenuIcon name="bridge" />
              {MAIN_MENU_LABELS[0]}
            </button>
            <button className="menu" type="button" disabled title="This opens after an alignment is stored">
              <MenuIcon name="data" />
              {MAIN_MENU_LABELS[1]}
            </button>
            <button className="menu" type="button" onClick={requireAuth}>
              <MenuIcon name="prep" />
              {MAIN_MENU_LABELS[2]}
            </button>
            <button className="menu" type="button" onClick={requireAuth}>
              <MenuIcon name="cast" />
              {MAIN_MENU_LABELS[3]}
            </button>
            <button className="menu" type="button" onClick={requireAuth}>
              <MenuIcon name="survey" />
              {MAIN_MENU_LABELS[4]}
            </button>
          </div>
        </header>
        <section className="page home-screen">
          <header className="home-hero">
            <h1>BC Geometry Control</h1>
            <p className="home-subtitle">Balanced Cantilever Bridge Geometry Control System</p>
            <p className="home-tagline">From Design Geometry to Construction Accuracy</p>
          </header>
          <div className="home-showcase home-showcase-with-login">
            <div className="home-bridge-card">
              <div className="bridge-image-container">
                <img src="/bc-bridge-form-traveller.png" alt="Balanced cantilever bridge with a form traveller on each side of the deck." />
              </div>
            </div>
            <HomeLoginPanel />
          </div>
          <div className="home-workflows" aria-label="Application workflows">
            <button type="button" className="home-workflow-card" onClick={requireAuth}>
              <span className="home-workflow-icon" aria-hidden="true">
                <MenuIcon name="prep" />
              </span>
              <span className="home-workflow-title">Preparation for Casting</span>
              <span className="home-workflow-desc">Alignment, Spans, Segments &amp; Control Lines</span>
            </button>
            <button type="button" className="home-workflow-card" onClick={requireAuth}>
              <span className="home-workflow-icon" aria-hidden="true">
                <MenuIcon name="cast" />
              </span>
              <span className="home-workflow-title">Casting Control</span>
              <span className="home-workflow-desc">Setting-Out, Erection Control &amp; F/T Approval</span>
            </button>
            <button type="button" className="home-workflow-card" onClick={requireAuth}>
              <span className="home-workflow-icon" aria-hidden="true">
                <MenuIcon name="survey" />
              </span>
              <span className="home-workflow-title">Cast &amp; Survey</span>
              <span className="home-workflow-desc">Survey Submission &amp; Construction Monitoring</span>
            </button>
          </div>
          <footer className="home-footer">
            <p className="home-footer-company">ENVICO CONSULTANTS CO., LTD.</p>
            <p>Developed by Dr. Agha Intizar Mehdi</p>
            <p>© 2026 ENVICO CONSULTANTS CO., LTD. All rights reserved.</p>
            <p>
              Website:{" "}
              <a href="http://envico.biz/e/" target="_blank" rel="noopener noreferrer">
                http://envico.biz/e/
              </a>
            </p>
          </footer>
        </section>
      </div>
    )
  }

  if (!state || !approved || !geometry) return <div id="app" style={navReady ? undefined : { visibility: "hidden" }} aria-busy="true" />
  const {
    view,
    form,
    methodBApproved,
    deflectionGroupIndex,
    deflectionView,
    deflectionReference,
    deflectionColumns,
    deflectionReview,
    deflectionGroup,
    controlGroupIndex,
    controlReference,
    controlView,
    controlTable,
    controlLayout,
    controlCamberPreview,
  } = geometry
  const draftLocalX = methodBLocalX(
    form.segments.map((segment: SegmentRow) => Number(segment.length) || 0),
    groupEndGap(form.group),
  )
  const nodeCount = form.segments.length ? form.segments.length + 1 : 0
  const nodeIds = Array.from({ length: nodeCount }, (_, index) => nodeStorageId(form.key, index, nodeCount))
  const nodeLabels = form.segments.map((segment: SegmentRow) => segment.label)
  if (form.segments.length) nodeLabels.push(displayedFinalLabel(form.segments[form.segments.length - 1]?.label || "", form.group.finalLabel))
  const storedRefs = readReferences(form.group.references)
  const activeFirst = storedRefs.first.filter((id) => nodeIds.includes(id))
  const referenceNotes = referenceAssignmentErrors(storedRefs, nodeIds, nodeLabels)
  const referenceCells = (index: number) => {
    const id = nodeIds[index] || ""
    const isFirst = activeFirst.includes(id)
    const assigned = storedRefs.assign[id] || ""
    const stale = !isFirst && Boolean(assigned) && !activeFirst.includes(assigned)
    const staleLabel = nodeLabels[nodeIds.indexOf(assigned)] || "Previous reference"
    return (
      <>
        <td className="first">
          <input
            type="checkbox"
            aria-label={`First ${nodeLabels[index] || index + 1}`}
            checked={isFirst}
            disabled={!canEdit}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => change(setNodeReference(state, index, { first: event.target.checked }), undefined, "segment")}
          />
        </td>
        <td>
          <select
            className="reference-node"
            aria-label={`Reference for ${nodeLabels[index] || index + 1}`}
            disabled={!canEdit || isFirst}
            value={isFirst ? id : assigned}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => change(setNodeReference(state, index, { assign: event.target.value }), undefined, "segment")}
          >
            {isFirst ? <option value={id}>Self</option> : <option value="">Local tangent</option>}
            {isFirst
              ? null
              : activeFirst.map((refId) => (
                  <option key={refId} value={refId}>
                    {nodeLabels[nodeIds.indexOf(refId)] || refId}
                  </option>
                ))}
            {stale ? <option value={assigned}>{staleLabel} (reassign)</option> : null}
          </select>
        </td>
      </>
    )
  }
  const selectedFrame = bcmFrame(view.laid.piers, form.groupIndex, 0, 0)
  const selectedStart = selectedFrame.piers[0]
  const selectedEnd = selectedFrame.piers[selectedFrame.piers.length - 1]
  const selectedBcm = Math.abs((Number(selectedEnd?.station) || 0) - (Number(selectedStart?.station) || 0))
  const show = (name: Tab) => {
    if (name === "span" || name === "segment") fit.current[name] = true
    setTab(name)
  }
  const canEdit = auth.showEngineeringActions
  const setViewState = (next: AppState, refit?: FitKey) => {
    if (refit) fit.current[refit] = true
    setState({ ...next, applyNote: "" })
  }
  const change = (next: AppState, refit?: FitKey, _store?: "info" | "segment") => {
    if (!canEdit) return
    setViewState(next, refit)
  }
  const panelState = (next: AppState) => {
    if (canEdit) change(next)
    else setViewState(next)
  }
  const commitProject = async (after?: () => void) => {
    if (auth.engineeringReadOnly) {
      const draft = stateRef.current
      if (draft) setState({ ...draft, applyNote: "Your role cannot apply engineering changes." })
      return
    }
    const draft = stateRef.current
    const stored = approvedRef.current
    if (!draft || !stored) return
    const result = applyProject(draft, stored)
    if (!result.ok) {
      setState({ ...draft, applyNote: result.messages.join(" ") })
      return
    }
    const published = await publishApproved(result.state)
    if (!published.ok) {
      setState({ ...draft, applyNote: published.message })
      return
    }
    savedAtRef.current = published.savedAt
    const next = structuredClone(result.state)
    approvedRef.current = next
    setApproved(next)
    persist(next)
    setState(structuredClone(next))
    setScopeProject(next.info.projectName || "")
    setScopePackage(next.info.packageName || "")
    void listSharedProjects().then(setCatalog)
    setRemoteNote("")
    fit.current = { alignment: true, span: true, segment: true }
    setPaint((count) => count + 1)
    after?.()
  }
  const refreshBridgeScopes = () => {
    void listDownstreamScopes().then((scopes) => {
      setBridgeScopes(scopes)
      setScopesReady(true)
    })
  }
  const commitSurvey = async (surveys: SurveyState) => {
    if (!auth.canSubmitSurvey && !auth.canCancelSurvey) {
      return { ok: false, message: "Your role cannot save survey data." }
    }
    const draft = stateRef.current
    const stored = approvedRef.current
    if (!draft || !stored) return { ok: false, message: "The survey could not be saved." }
    const approvedNext = { ...stored, surveys }
    const blockedSurvey = downstreamWriteBlock(stored, approvedNext)
    if (blockedSurvey) return { ok: false, message: blockedSurvey }
    const published = await publishApproved(approvedNext)
    if (!published.ok) return { ok: false, message: published.message }
    savedAtRef.current = published.savedAt
    const saved = structuredClone(approvedNext)
    approvedRef.current = saved
    setApproved(saved)
    const current = stateRef.current
    if (!current) return { ok: false, message: "The survey could not be saved." }
    const draftNext = { ...current, surveys }
    stateRef.current = draftNext
    setState(structuredClone(draftNext))
    persist(saved)
    return { ok: true, message: "" }
  }
  const commitFormTraveller = async (formTraveller: FtState) => {
    if (auth.engineeringReadOnly) return { ok: false, message: "Your role cannot save F/T settings." }
    const draft = stateRef.current
    const stored = approvedRef.current
    if (!draft || !stored) return { ok: false, message: "The F/T setting could not be saved." }
    const blocked = formTravellerChangeBlocked(stored.castingApproval, stored.projectId, stored.info.packageName || "", stored.formTraveller, formTraveller)
    if (blocked) return { ok: false, message: blocked }
    const approvedNext = { ...stored, formTraveller }
    const sequence = ftSequenceWriteBlock(stored, approvedNext)
    if (sequence) return { ok: false, message: sequence }
    const published = await publishApproved(approvedNext)
    if (!published.ok) return { ok: false, message: published.message }
    savedAtRef.current = published.savedAt
    const saved = structuredClone(approvedNext)
    approvedRef.current = saved
    setApproved(saved)
    const current = stateRef.current
    if (!current) return { ok: false, message: "The F/T setting could not be saved." }
    const draftNext = { ...current, formTraveller }
    stateRef.current = draftNext
    setState(structuredClone(draftNext))
    persist(saved)
    return { ok: true, message: "" }
  }
  const commitCastingApproval = async (castingApproval: CastingApprovalState) => {
    if (auth.engineeringReadOnly) return { ok: false as const, message: "Your role cannot change casting approvals.", state: null }
    const draft = stateRef.current
    const stored = approvedRef.current
    if (!draft || !stored) return { ok: false as const, message: "The casting approval could not be saved.", state: null }
    const lostApprovals = lostActiveCastingApprovals(stored.castingApproval, castingApproval)
    const cancelledNodes = lostApprovals.map((approval) => ({
      bcmKey: approval.bcmKey,
      nodeId: approval.nextNodeId,
      nodeLabel: approval.nextLabel,
    }))
    const surveys = cancelSurveysForNodes(stored.surveys, cancelledNodes, auth.user?.role ?? null)
    const draftSurveys = cancelSurveysForNodes(draft.surveys, cancelledNodes, auth.user?.role ?? null)
    const approvedNext = { ...stored, castingApproval, surveys }
    const sequence = ftSequenceWriteBlock(stored, approvedNext)
    if (sequence) return { ok: false as const, message: sequence, state: null }
    const blockedCasting = downstreamWriteBlock(stored, approvedNext)
    if (blockedCasting) return { ok: false as const, message: blockedCasting, state: null }
    const published = await publishApproved(approvedNext)
    if (!published.ok) return { ok: false as const, message: published.message, state: null }
    savedAtRef.current = published.savedAt
    const saved = structuredClone(approvedNext)
    approvedRef.current = saved
    setApproved(saved)
    const current = stateRef.current
    if (!current) return { ok: false as const, message: "The casting approval could not be saved.", state: null }
    const draftNext = { ...current, castingApproval, surveys: draftSurveys }
    stateRef.current = draftNext
    setState(structuredClone(draftNext))
    persist(saved)
    return { ok: true as const, message: "", state: draftNext }
  }
  const warnings =
    tab === "alignment"
      ? [...state.importWarnings, ...form.geom.warnings, ...form.profile.warnings]
      : tab === "span"
        ? form.spanLayout.warnings
        : [...view.segmentLayout.notes, ...view.segmentLayout.warnings]
  const unsaved =
    tab === "information"
      ? infoChanged(state, approved)
      : tab === "alignment"
        ? alignmentChanged(state, approved)
        : tab === "span"
          ? spanChanged(state, approved)
          : tab === "segment"
            ? segmentChanged(state, approved)
            : tab === "deflection"
              ? constructionDeflectionChanged(state, approved)
          : tab === "control"
            ? controlLineChanged(state.controlLine, approved.controlLine)
            : false
  const settingUnsaved = settingOutChanged(state.settingOut, approved.settingOut)
  const surveyUnsaved = surveyChanged(state.surveys, approved.surveys)
  const formUnsaved = formTravellerChanged(state.formTraveller, approved.formTraveller)
  const pageUnsaved = mainMenu === "casting" ? (castingTab === "form-traveller" ? formUnsaved : settingUnsaved) : mainMenu === "cast-survey" ? surveyUnsaved : unsaved
  const parts: string[] = []
  if (mainMenu === "cast-survey") {
    parts.push("Survey submission")
  } else if (mainMenu === "casting") {
    const settingGroup = Math.min(state.settingOut?.group || 0, view.maxStart)
    const startPier = view.laid.piers[settingGroup]
    const endPier = view.laid.piers[Math.min(settingGroup + 3, Math.max(0, view.laid.piers.length - 1))]
    parts.push(startPier && endPier ? `BCM ${startPier.name} to ${endPier.name}` : "BCM")
  } else if (tab === "information") {
    parts.push(approved.info.projectName || "No project")
  } else if (tab === "alignment") {
    parts.push(`Horizontal length ${fmt(view.geom.length, 3)} m`)
    if (view.profile.samples.length) {
      parts.push(`Vertical stations ${fmt(view.profile.startStation, 3)} to ${fmt(view.profile.endStation, 3)} m`)
    }
    parts.push(...warnings)
  } else if (tab === "span") {
    if (!approved.applied) parts.push("Apply the alignment to send the plan and profile to this span.")
    else parts.push(`Applied plan ${fmt(view.appliedGeom?.length, 3)} m`)
    if (view.spanLayout.piers.length) {
      parts.push(`${view.spanLayout.piers.length} piers, first at chainage ${fmt(view.spanLayout.piers[0].km, 3)}`)
    }
    parts.push(...view.spanLayout.warnings)
  } else if (tab === "segment") {
    const names = methodBApproved.piers.map((pier) => pier.name)
    parts.push(`BCM ${names[0] || ""} to ${names[names.length - 1] || ""}`, `BCM length ${fmt(methodBApproved.bcmLength, 3)} m`)
    if (methodBApproved.segments.length) parts.push(`segments ${fmt(methodBApproved.sum, 3)} m`)
    parts.push(...methodBApproved.notes, ...methodBApproved.warnings)
  } else if (tab === "deflection") {
    const names = deflectionView.frame.piers.map((pier: { name: string }) => pier.name)
    parts.push(`BCM ${names[0] || ""} to ${names[names.length - 1] || ""}`)
    const segmentCount = Math.max(0, deflectionColumns.length - 1)
    parts.push(`${segmentCount} segments · ${deflectionColumns.length} boundary nodes · deflections (mm)`)
    if (!deflectionColumns.length) parts.push("Apply segment lengths before entering deflections.")
    if (deflectionReview) parts.push(deflectionReview)
  } else if (tab === "control") {
    const names = controlView.frame.piers.map((pier: { name: string }) => pier.name)
    parts.push(`BCM ${names[0] || ""} to ${names[names.length - 1] || ""}`)
    parts.push(`${Math.max(0, controlReference.labels.length - 1)} segments · ${controlReference.labels.length} boundary nodes`)
    if (!controlReference.labels.length) parts.push("Apply segment lengths before calculating control lines.")
    if (controlTable.approvalMessage) parts.push(controlTable.approvalMessage)
    if (controlTable.review) parts.push(controlTable.review)
  }
  parts.push(pageUnsaved ? "Unsaved changes" : "Saved")
  const warn =
    pageUnsaved ||
    Boolean(remoteNote) ||
    (mainMenu === "cast-survey"
      ? false
      : tab === "segment"
      ? methodBApproved.warnings.length > 0
      : tab === "deflection"
        ? Boolean(deflectionReview)
        : tab === "control"
          ? Boolean(controlTable.review)
      : tab === "span"
        ? form.spanLayout.warnings.length > 0
        : tab === "alignment"
          ? warnings.length > 0
          : false)
  if (state.applyNote) parts.push(state.applyNote)
  if (remoteNote) parts.push(remoteNote)
  const bySpan = state.span.input !== "km"
  const labels: string[] = []
  for (let index = 0; index <= view.maxStart && view.laid.piers.length; index++) {
    const end = view.laid.piers[Math.min(index + 3, view.laid.piers.length - 1)]
    labels.push(`${view.laid.piers[index].name} to ${end.name}`)
  }
  if (!labels.length) labels.push("No piers")
  const adoptProject = (next: AppState, savedAt: string, bcm?: number | null) => {
    persist(next)
    savedAtRef.current = savedAt
    const saved = structuredClone(next)
    approvedRef.current = saved
    setApproved(saved)
    setState(structuredClone(saved))
    setRemoteNote("")
    fit.current = { alignment: true, span: true, segment: true }
    setPaint((count) => count + 1)
    const openedLabels = bcmLabelsFor(next)
    setScopeProject(next.info.projectName || "")
    setScopePackage(next.info.packageName || "")
    const storedBcm = openedLabels.length ? Math.min(next.settingOut?.group || next.surveys?.group || 0, openedLabels.length - 1) : null
    setScopeBcm(bcm === undefined ? storedBcm : bcm != null && bcm >= 0 && bcm < openedLabels.length ? bcm : null)
    setPendingId("")
    void listSharedProjects().then(setCatalog)
    refreshBridgeScopes()
  }
  const guardSwitch = (action: () => void) => {
    const draft = stateRef.current
    const saved = approvedRef.current
    if (draft && saved && projectHasUnsavedEdits(draft, saved)) {
      pendingSwitch.current = action
      setConfirmSwitch(true)
      return
    }
    action()
  }
  const showOpen = () => {
    guardSwitch(() => {
      void listSharedProjects().then((projects) => {
        setCatalog(projects)
        setDialogNote(projects.length ? "" : "No saved projects exist yet.")
        setOpenDialog(true)
      })
    })
  }
  const showCreate = () => {
    if (!auth.canCreateProjects) return
    guardSwitch(() => {
      setDialogNote("")
      setCreateName("")
      setCreatePackage("")
      setCreateDialog(true)
    })
  }
  const openChosen = (id: string) => {
    void openSharedProject(id).then((loaded) => {
      if (!loaded) {
        setDialogNote("That project could not be opened.")
        return
      }
      adoptProject(loaded.state, loaded.savedAt)
      setOpenDialog(false)
      setDialogNote("")
    })
  }
  const createChosen = () => {
    void createSharedProject(createName, createPackage).then((created) => {
      if (!created.ok) {
        setDialogNote(created.message)
        return
      }
      adoptProject(created.state, created.savedAt)
      setCreateDialog(false)
      setDialogNote("")
    })
  }
  const downstreamMenu = mainMenu === "casting" || mainMenu === "cast-survey"
  const selectionCatalog = downstreamMenu
    ? catalog.filter((item) => bridgeScopes.some((scope) => scope.projectId === item.id))
    : catalog
  const scopePackages = packagesFor(selectionCatalog, scopeProject)
  const scopeRecord = scopePackages.find((item) => item.packageName === scopePackage)
  const scopeMatched = Boolean(scopeRecord && approved.projectId === scopeRecord.id)
  const scopeBcmLabels = scopeMatched ? bcmLabelsFor(approved) : []
  const bcmOptions = scopeBcmLabels.map((label, index) => ({
    index,
    label,
    key: bcmKeyForIndex(view.laid.piers, index) || "",
  }))
  const visibleBcmOptions = downstreamMenu
    ? bcmOptions.filter((option) => option.key && bridgeScopes.some((scope) => scope.projectId === approved.projectId && scope.bcmKey === option.key))
    : bcmOptions
  const selectedScopeBcm =
    downstreamMenu
      ? scopeBcm != null && visibleBcmOptions.some((option) => option.index === scopeBcm)
        ? scopeBcm
        : null
      : scopeBcm
  const pendingSelection = pendingId !== "" && approved.projectId !== pendingId
  const selectionNotice = downstreamMenu
    ? downstreamScopeNotice({
        catalogReady,
        scopesReady,
        approvedProjectCount: selectionCatalog.length,
        projectName: scopeProject,
        projectAvailable: projectNames(selectionCatalog).includes(scopeProject),
        packageName: scopePackage,
        approvedBcmCount: visibleBcmOptions.length,
        bcmSelected: selectedScopeBcm != null,
        pending: pendingSelection,
      })
    : scopeNotice({
        catalogReady,
        projectCount: catalog.length,
        projectName: scopeProject,
        projectAvailable: projectNames(catalog).includes(scopeProject),
        packageName: scopePackage,
        bcmCount: scopeBcmLabels.length,
        bcmSelected: scopeBcm != null && scopeBcm >= 0 && scopeBcm < scopeBcmLabels.length,
        pending: pendingSelection,
      })
  const keptDownstreamBcm = (state: AppState, projectId: string, index: number) => {
    if (index < 0) return null
    if (!downstreamMenu) return index
    const key = bcmKeyForIndex(picture(state).laid.piers, index)
    if (!key || !bridgeScopes.some((scope) => scope.projectId === projectId && scope.bcmKey === key)) return null
    return index
  }
  const selectScopeProject = (name: string) => {
    guardSwitch(() => {
      setScopeProject(name)
      setScopeBcm(null)
      const kept = packagesFor(selectionCatalog, name).find((item) => item.packageName === scopePackage)
      if (!kept) {
        setScopePackage("")
        setPendingId("")
        return
      }
      if (kept.id === approved.projectId) {
        setPendingId("")
        return
      }
      setPendingId(kept.id)
      void openSharedProject(kept.id).then((loaded) => {
        if (!loaded) {
          setPendingId("")
          setDialogNote("That project could not be opened.")
          return
        }
        adoptProject(loaded.state, loaded.savedAt, null)
      })
    })
  }
  const selectScopePackage = (packageName: string) => {
    guardSwitch(() => {
      const match = packagesFor(selectionCatalog, scopeProject).find((item) => item.packageName === packageName)
      if (!match) return
      const previous = scopeBcm != null ? (scopeMatched ? bcmLabelsFor(approved)[scopeBcm] || "" : "") : ""
      setScopePackage(packageName)
      setScopeBcm(null)
      if (match.id === approved.projectId) {
        const nextLabels = bcmLabelsFor(approved)
        const index = previous ? nextLabels.indexOf(previous) : -1
        setScopeBcm(keptDownstreamBcm(approved, match.id, index))
        setPendingId("")
        return
      }
      setPendingId(match.id)
      void openSharedProject(match.id).then((loaded) => {
        if (!loaded) {
          setPendingId("")
          setDialogNote("That project could not be opened.")
          return
        }
        const nextLabels = bcmLabelsFor(loaded.state)
        const index = previous ? nextLabels.indexOf(previous) : -1
        adoptProject(loaded.state, loaded.savedAt, keptDownstreamBcm(loaded.state, match.id, index))
      })
    })
  }
  const selectScopeBcm = (index: number) => {
    if (!scopeMatched || !Number.isInteger(index) || index < 0 || index >= scopeBcmLabels.length) return
    if (downstreamMenu && !visibleBcmOptions.some((option) => option.index === index)) return
    setScopeBcm(index)
  }
  const selection = {
    catalog: selectionCatalog,
    projectName: scopeProject,
    packageName: scopePackage,
    bcmIndex: selectedScopeBcm,
    bcmLabels: scopeBcmLabels,
    bcmOptions: visibleBcmOptions,
    notice: selectionNotice,
    onProject: selectScopeProject,
    onPackage: selectScopePackage,
    onBcm: selectScopeBcm,
  }
  const layoutLabels = selectionNotice ? scopeBcmLabels : bcmLabelsFor(approved)
  const scopeKey = `${approved.projectId}:${scopePackage}:${selectedScopeBcm ?? "none"}`
  const bridgeApproval = activeBcBridgeApproval(
    approved.bcBridgeApprovals,
    approved.projectId,
    approved.info.packageName || "",
    controlReference.bcmKey,
  )
  const bridgeWhen = bridgeApproval?.approvedAt ? new Date(bridgeApproval.approvedAt).toLocaleString() : ""
  const bridgeStatus = bridgeApproval
    ? `Approved BC Bridge${bridgeApproval.approvedByName ? ` · ${bridgeApproval.approvedByName}` : ""}${bridgeWhen ? ` · ${bridgeWhen}` : ""}`
    : "Not Approved"
  const bcmHidden = isBcmHidden(
    approved.bcmVisibility,
    approved.projectId,
    approved.info.packageName || "",
    controlReference.bcmKey,
  )
  const hiddenRow = (approved.bcmVisibility || []).find((row) => row.bcmKey === controlReference.bcmKey && row.hidden)
  const hiddenWhen = hiddenRow?.hiddenAt ? new Date(hiddenRow.hiddenAt).toLocaleString() : ""
  const visibilityStatus = bcmHidden
    ? `Hidden from Casting & Survey${hiddenRow?.hiddenByName ? ` · ${hiddenRow.hiddenByName}` : ""}${hiddenWhen ? ` · ${hiddenWhen}` : ""}`
    : "Visible in Casting & Survey"
  const askBcBridge = (mode: "approve" | "revoke") => {
    if (!auth.canApproveBcBridge) return
    const preparationSaved = !projectHasUnsavedEdits(state, approved)
    const ready = controlLineReadyForApproval({
      nodeIds: controlReference.ids,
      savedGroup: approved.controlLine?.byGroup?.[controlReference.bcmKey],
      draftMatchesSaved: preparationSaved && !controlCamberPreview,
      preparationSaved,
    })
    if (!ready.ok) {
      setBcBridgeNote(ready.message || SAVE_BEFORE_BC_BRIDGE)
      return
    }
    pendingBridge.current = {
      bcmKey: controlReference.bcmKey,
      bcmLabel: labels[controlGroupIndex] || controlReference.bcmKey,
    }
    setBcBridgeNote("")
    setBcBridgePrompt(mode)
  }
  const confirmBcBridge = async () => {
    const pending = pendingBridge.current
    const mode = bcBridgePrompt
    setBcBridgePrompt(null)
    if (!pending || !mode || !approved.projectId) return
    const result = await saveBcBridgeDecision(
      mode === "approve" ? "approve-bc-bridge" : "revoke-bc-bridge",
      approved.projectId,
      pending.bcmKey,
      pending.bcmLabel,
    )
    if (!result.ok) {
      setBcBridgeNote(result.message)
      return
    }
    const next = applySaved(result.record, freshState())
    if (!next) {
      setBcBridgeNote("The BC Bridge approval could not be opened.")
      return
    }
    const saved = structuredClone(next)
    savedAtRef.current = result.savedAt
    approvedRef.current = saved
    stateRef.current = structuredClone(saved)
    setApproved(saved)
    setState(structuredClone(saved))
    persist(saved)
    setBcBridgeNote("")
    refreshBridgeScopes()
    if (mode === "revoke") setScopeBcm(null)
  }
  const askVisibility = (mode: "hide" | "restore") => {
    if (!auth.canSetBcmVisibility || !controlReference.bcmKey) return
    pendingBridge.current = {
      bcmKey: controlReference.bcmKey,
      bcmLabel: labels[controlGroupIndex] || controlReference.bcmKey,
    }
    setBcBridgeNote("")
    setVisibilityPrompt(mode)
  }
  const confirmVisibility = async () => {
    const pending = pendingBridge.current
    const mode = visibilityPrompt
    setVisibilityPrompt(null)
    if (!pending || !mode || !approved.projectId) return
    const result = await saveBcmVisibility(
      mode === "hide" ? "hide-bcm" : "restore-bcm",
      approved.projectId,
      pending.bcmKey,
      pending.bcmLabel,
    )
    if (!result.ok) {
      setBcBridgeNote(result.message)
      return
    }
    const applyVisibility = (current: AppState) => ({ ...current, bcmVisibility: result.visibility })
    const savedApproved = applyVisibility(approvedRef.current || approved)
    const savedDraft = applyVisibility(stateRef.current || state)
    approvedRef.current = savedApproved
    stateRef.current = savedDraft
    setApproved(savedApproved)
    setState(savedDraft)
    persist(savedApproved)
    setBcBridgeNote("")
    refreshBridgeScopes()
    if (mode === "hide") {
      const openKey = scopeBcm == null ? "" : bcmKeyForIndex(picture(approved).laid.piers, scopeBcm) || ""
      if (openKey === pending.bcmKey) setScopeBcm(null)
    }
  }
  return (
    <div
      id="app"
      className={
        auth.engineeringViewOnly ? (auth.isSurveyor ? "viewer-mode surveyor-mode" : "viewer-mode") : undefined
      }
      style={navReady ? undefined : { visibility: "hidden" }}
    >
      <header className="menubar">
        <div className="menubar-tabs">
        <button
          className={mainMenu === "geometry" ? "menu active" : "menu"}
          type="button"
          onClick={() => setMainMenu("geometry")}
        >
          <MenuIcon name="bridge" />
          {MAIN_MENU_LABELS[0]}
        </button>
        <button className="menu" type="button" disabled title="This opens after an alignment is stored">
          <MenuIcon name="data" />
          {MAIN_MENU_LABELS[1]}
        </button>
        <button
          className={mainMenu === "preparation" ? "menu active" : "menu"}
          type="button"
          onClick={() => setMainMenu("preparation")}
        >
          <MenuIcon name="prep" />
          {MAIN_MENU_LABELS[2]}
        </button>
        <button
          className={mainMenu === "casting" ? "menu active" : "menu"}
          type="button"
          onClick={() => setMainMenu("casting")}
        >
          <MenuIcon name="cast" />
          {MAIN_MENU_LABELS[3]}
        </button>
        <button
          className={mainMenu === "cast-survey" ? "menu active" : "menu"}
          type="button"
          onClick={() => setMainMenu("cast-survey")}
        >
          <MenuIcon name="survey" />
          {MAIN_MENU_LABELS[4]}
        </button>
        </div>
        <UserMenu />
      </header>
      {mainMenu === "preparation" || mainMenu === "casting" || mainMenu === "cast-survey" ? (
        <ProjectBar
          variant={mainMenu === "cast-survey" ? "survey" : undefined}
          title={SURVEY_TAB_LABELS[0]}
          projectName={mainMenu === "preparation" ? approved.info.projectName || "Untitled" : scopeProject || "Untitled"}
          packageName={mainMenu === "preparation" ? approved.info.packageName || "" : scopePackage}
          catalog={catalog}
          note={dialogNote}
          open={openDialog}
          create={createDialog}
          confirm={confirmSwitch}
          draftName={createName}
          draftPackage={createPackage}
          onDraftName={setCreateName}
          onDraftPackage={setCreatePackage}
          onShowOpen={showOpen}
          onShowCreate={showCreate}
          onClose={() => {
            setOpenDialog(false)
            setCreateDialog(false)
            setDialogNote("")
          }}
          onOpen={openChosen}
          onCreate={createChosen}
          onStay={() => {
            pendingSwitch.current = null
            setConfirmSwitch(false)
          }}
          onDiscard={() => {
            const action = pendingSwitch.current
            pendingSwitch.current = null
            setConfirmSwitch(false)
            action?.()
          }}
          showActions={mainMenu === "preparation"}
          allowCreate={auth.canCreateProjects}
        />
      ) : null}
      {mainMenu === "casting" ? (
        <nav className="casting-tabs" aria-label="Casting Control">
          {CASTING_TABS.map(({ id, label, icon }) => (
            <button
              key={id}
              type="button"
              className={castingTab === id ? "active" : undefined}
              aria-current={castingTab === id ? "page" : undefined}
              onClick={() => setCastingTab(id)}
            >
              <CastingTabIcon name={icon} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      ) : null}
      {mainMenu === "preparation" ? (
        <nav className="preparation-tabs" aria-label="Preparation for Casting">
          {PREPARATION_TABS.map(({ id, label, icon }) => (
            <button
              key={id}
              type="button"
              className={tab === id ? "active" : undefined}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => show(id)}
            >
              <PreparationTabIcon name={icon} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      ) : null}

      <section className="page home-screen" hidden={mainMenu !== "geometry"}>
        <header className="home-hero">
          <h1>BC Geometry Control</h1>
          <p className="home-subtitle">Balanced Cantilever Bridge Geometry Control System</p>
          <p className="home-tagline">From Design Geometry to Construction Accuracy</p>
        </header>
        <div className="home-showcase">
          <div className="home-bridge-card">
            <div className="bridge-image-container">
              <img src="/bc-bridge-form-traveller.png" alt="Balanced cantilever bridge with a form traveller on each side of the deck." />
            </div>
          </div>
        </div>
        <div className="home-workflows" aria-label="Application workflows">
          <button type="button" className="home-workflow-card" onClick={() => setMainMenu("preparation")}>
            <span className="home-workflow-icon" aria-hidden="true">
              <MenuIcon name="prep" />
            </span>
            <span className="home-workflow-title">Preparation for Casting</span>
            <span className="home-workflow-desc">Alignment, Spans, Segments &amp; Control Lines</span>
          </button>
          <button type="button" className="home-workflow-card" onClick={() => setMainMenu("casting")}>
            <span className="home-workflow-icon" aria-hidden="true">
              <MenuIcon name="cast" />
            </span>
            <span className="home-workflow-title">Casting Control</span>
            <span className="home-workflow-desc">Setting-Out, Erection Control &amp; F/T Approval</span>
          </button>
          <button type="button" className="home-workflow-card" onClick={() => setMainMenu("cast-survey")}>
            <span className="home-workflow-icon" aria-hidden="true">
              <MenuIcon name="survey" />
            </span>
            <span className="home-workflow-title">Cast &amp; Survey</span>
            <span className="home-workflow-desc">Survey Submission &amp; Construction Monitoring</span>
          </button>
        </div>
        <footer className="home-footer">
          <p className="home-footer-company">ENVICO CONSULTANTS CO., LTD.</p>
          <p>Developed by Dr. Agha Intizar Mehdi</p>
          <p>© 2026 ENVICO CONSULTANTS CO., LTD. All rights reserved.</p>
          <p>
            Website:{" "}
            <a href="http://envico.biz/e/" target="_blank" rel="noopener noreferrer">
              http://envico.biz/e/
            </a>
          </p>
        </footer>
      </section>

      <section className="page" hidden={mainMenu !== "preparation" || tab !== "information"}>
        <form className="form" onSubmit={(event) => event.preventDefault()}>
          <label htmlFor="project-name">Project Name</label>
          <input id="project-name" readOnly={!canEdit} value={state.info.projectName} onChange={(event) => change({ ...state, info: { ...state.info, projectName: event.currentTarget.value } })} />
          <label htmlFor="package-name">Package Name</label>
          <input id="package-name" readOnly={!canEdit} value={state.info.packageName} onChange={(event) => change({ ...state, info: { ...state.info, packageName: event.currentTarget.value } })} />
          <label htmlFor="description">Description</label>
          <input id="description" readOnly={!canEdit} value={state.info.description} onChange={(event) => change({ ...state, info: { ...state.info, description: event.currentTarget.value } })} />
          <h2>Casting constants</h2>
          {(
            [
              ["girder-depth", "Girder Depth", "girderDepth"],
              ["cp-offset", "Control Point Offset", "controlPointOffset"],
              ["form-support", "Dis. form Support to E", "formSupport"],
              ["epoxy", "Epoxy Thickness", "epoxy"],
            ] as const
          ).map(([id, label, key]) => (
            <span key={id} style={{ display: "contents" }}>
              <label htmlFor={id}>{label}</label>
              <input
                id={id}
                inputMode="decimal"
                readOnly={!canEdit}
                value={String(state.info[key] ?? "")}
                onChange={(event) => {
                  const n = readNumber(event.currentTarget.value)
                  if (n == null) return
                  change({ ...state, info: { ...state.info, [key]: n } })
                }}
              />
            </span>
          ))}
          {canEdit ? (
            <div className="apply-bar">
              <button type="button" onClick={() => { void commitProject() }}>Apply</button>
              <span className={unsaved && tab === "information" ? "save-state unsaved" : "save-state"}>{unsaved && tab === "information" ? "Unsaved changes" : "Saved"}</span>
            </div>
          ) : null}
        </form>
      </section>

      <section className="page" hidden={mainMenu !== "preparation" || tab !== "alignment"}>
        <div className="align">
          <div className="pane">
            <div className="tools">
              {canEdit ? <button type="button" onClick={() => fileRef.current?.click()}>Import DWG / DXF</button> : null}
              <input
                ref={fileRef}
                type="file"
                accept=".dwg,.dxf,application/acad,application/dxf"
                hidden
                onChange={async (event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ""
                  const current = stateRef.current
                  if (!file || !current) return
                  const lower = file.name.toLowerCase()
                  if (!lower.endsWith(".dwg") && !lower.endsWith(".dxf")) {
                    change({ ...current, importWarnings: [`${file.name} is not a DWG or DXF file.`] })
                    return
                  }
                  try {
                    const result = lower.endsWith(".dwg") ? await importDwg(await file.arrayBuffer()) : importDxf(await file.text())
                    const latest = stateRef.current
                    if (!latest) return
                    if (!result.points.length) change({ ...latest, importWarnings: result.warnings.length ? result.warnings : [`${file.name} did not contain a usable alignment.`] })
                    else change({ ...latest, horizontal: result.points, selectedH: 0, importWarnings: [`Imported ${result.points.length} intersection points from ${file.name}.`, ...result.warnings] }, "alignment")
                  } catch (error) {
                    const latest = stateRef.current
                    if (latest) change({ ...latest, importWarnings: [`Could not read ${file.name}. ${error instanceof Error ? error.message : ""}`.trim()] })
                  }
                }}
              />
              <span className="note">The alignment layer should be named geocon. DWG and DXF are read in this browser.</span>
            </div>
            {canEdit ? (
              <div className="mode">
                <label><input type="radio" name="mode" value="ip" checked={mode === "ip"} onChange={() => setMode("ip")} /> Intersection Point (IP)</label>
                <label>
                  <input
                    type="radio"
                    name="mode"
                    value="line"
                    checked={mode === "line"}
                    onChange={() => {
                      setMode("line")
                      if (stateRef.current) change({ ...stateRef.current, importWarnings: ["Line and Arc import reads the DXF centerline and fills this intersection-point table."] })
                    }}
                  /> Line and Arc
                </label>
                <button type="button" onClick={() => stateRef.current && change(revertPoints(stateRef.current), "alignment")}>Revert Point</button>
              </div>
            ) : null}
            <div className="align-table-title">
              <h2>Horizontal Alignment</h2>
              <label className="circles"><input type="checkbox" disabled={!canEdit} checked={state.showCircles} onChange={(event) => change({ ...state, showCircles: event.target.checked })} /> Curve circles</label>
              {canEdit ? <button type="button" className="align-add" onClick={() => change(addHorizontal(state), "alignment")}>Add</button> : null}
              {canEdit ? <button type="button" className="align-delete" onClick={() => state.horizontal.length > 2 && change(removeAt(state, "horizontal", state.selectedH), "alignment")}>Delete</button> : null}
            </div>
            <div className="table-wrap align-data-table">
              <table>
                <thead>
                  <tr><th className="idx">#</th><th>X</th><th>Y</th><th>R</th><th>Center X</th><th>Center Y</th></tr>
                </thead>
                <tbody>
                  {state.horizontal.map((point, index) => (
                    <tr key={index} className={index === state.selectedH ? "selected" : undefined} onClick={() => setViewState({ ...state, selectedH: index })}>
                      <td className="idx">{index + 1}</td>
                      {(["x", "y"] as const).map((field) => (
                        <td key={field}><NumberCell readOnly={!canEdit} value={point[field]} digits={4} empty="keep" onValue={(value) => change(setPoint(state, index, field, value))} /></td>
                      ))}
                      <td><NumberCell readOnly={!canEdit} value={point.r || 0} digits={4} empty="zero" min0 onValue={(value) => change(setPoint(state, index, "r", value))} /></td>
                      {(["cx", "cy"] as const).map((field) => (
                        <td key={field}><NumberCell readOnly={!canEdit} value={point[field] || 0} digits={4} empty="zero" onValue={(value) => change(setPoint(state, index, field, value))} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="pane canvas-pane">
            <div className="legend">Red centerline · green radius · one row for each break point</div>
            <CanvasFrame
              ref={planRef}
              equal
              hud="plan"
              draw={(ctx, canvasView) => drawPlan(ctx, canvasView, view.geom, { selected: state.selectedH, showCircles: approved.showCircles })}
              onFit={() => {
                const current = approvedRef.current
                if (!current) return
                const next = picture(current)
                planRef.current?.fit(boundsOf([...next.geom.polyline, ...next.geom.markers], 20))
                planRef.current?.draw()
              }}
            />
          </div>
          <div className="pane">
            <div className="align-table-title">
              <h2>Vertical Alignment</h2>
              {canEdit ? <button type="button" className="align-add" onClick={() => change(addVertical(state), "alignment")}>Add</button> : null}
              {canEdit ? <button type="button" className="align-delete" onClick={() => state.vertical.length > 2 && change(removeAt(state, "vertical", state.selectedV), "alignment")}>Delete</button> : null}
            </div>
            <div className="table-wrap align-data-table">
              <table>
                <thead>
                  <tr><th className="idx">#</th><th>Station</th><th>Level</th><th>LVC</th></tr>
                </thead>
                <tbody>
                  {state.vertical.map((point, index) => (
                    <tr key={index} className={index === state.selectedV ? "selected" : undefined} onClick={() => setViewState({ ...state, selectedV: index })}>
                      <td className="idx">{index + 1}</td>
                      {(["station", "level"] as const).map((field) => (
                        <td key={field}><NumberCell readOnly={!canEdit} value={point[field]} digits={4} empty="keep" onValue={(value) => change(setVertical(state, index, field, value))} /></td>
                      ))}
                      <td><NumberCell readOnly={!canEdit} value={point.lvc || 0} digits={4} empty="zero" min0 onValue={(value) => change(setVertical(state, index, "lvc", value))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="pane canvas-pane">
            <div className="legend" id="profile-legend">{legend}</div>
            <CanvasFrame
              ref={profileRef}
              equal={false}
              exaggeration={4}
              hud="profile"
              draw={(ctx, canvasView) => drawProfile(ctx, canvasView, view.profile, approved.vertical as never)}
              onFit={() => {
                const current = approvedRef.current
                if (!current) return
                const next = picture(current)
                const samples = next.profile.samples.map((p: { station: number; level: number }) => ({ x: p.station, y: p.level }))
                const pvis = current.vertical.map((p) => ({ x: p.station, y: p.level }))
                profileRef.current?.fit(boundsOf([...samples, ...pvis], 1))
                profileRef.current?.draw()
              }}
            />
          </div>
          {canEdit ? (
            <div className="apply-bar">
              <button
                type="button"
                onClick={() => {
                  void commitProject(() => {
                    fit.current.span = true
                    setTab("span")
                  })
                }}
              >
                Apply
              </button>
              <span className={unsaved && tab === "alignment" ? "save-state unsaved" : "save-state"}>{unsaved && tab === "alignment" ? "Unsaved changes" : "Saved"}</span>
            </div>
          ) : null}
        </div>
      </section>

      <section className="page" hidden={mainMenu !== "preparation" || tab !== "span"}>
        <div className="span-layout">
          <div className="pane span-form">
            <div className="span-fields">
              <label htmlFor="span-offset">Offset from Align (m)</label>
              <NumberCell readOnly={!canEdit} id="span-offset" value={state.span.offset} digits={3} empty="keep" onValue={(offset) => change({ ...state, span: { ...state.span, offset } })} />
              <label htmlFor="span-dist">Dis. from IP1 to 1st Support (m)</label>
              <NumberCell id="span-dist" value={bySpan ? state.span.dist : view.spanLayout.dist} digits={3} empty="keep" readOnly={!canEdit || !bySpan} onValue={(dist) => change({ ...state, span: { ...state.span, dist } })} />
              <label htmlFor="span-ip1">Horz Align IP1 Kilometerage (m)</label>
              <NumberCell readOnly={!canEdit} id="span-ip1" value={state.span.ip1} digits={4} empty="keep" onValue={(ip1) => change({ ...state, span: { ...state.span, ip1 } })} />
            </div>
            <div className="mode">
              <span>Input by</span>
              <label><input type="radio" name="span-input" value="span" disabled={!canEdit} checked={bySpan} onChange={() => change({ ...state, span: { ...state.span, input: "span" } })} /> Span Length</label>
              <label><input type="radio" name="span-input" value="km" disabled={!canEdit} checked={!bySpan} onChange={() => change({ ...state, span: { ...state.span, input: "km", dist: view.spanLayout.dist } })} /> Kilometerage</label>
            </div>
            <div className="span-pier-title">
              <h2>Pier &amp; Span Length</h2>
              {canEdit ? <button type="button" className="span-add" onClick={() => change(addPier(state), "span")}>Add</button> : null}
              {canEdit ? <button type="button" className="span-delete" onClick={() => state.span.piers.length > 2 && change(removePier(state), "span")}>Delete</button> : null}
            </div>
            <div className="table-wrap span-pier-table">
              <table>
                <thead>
                  <tr><th className="idx">#</th><th className="name">Pier Name</th><th>Span Length (m)</th><th>Kilometerage (m)</th></tr>
                </thead>
                <tbody>
                  {state.span.piers.map((pier, index) => {
                    const laid = view.spanLayout.piers[index] || pier
                    return (
                      <tr key={`${index}-${state.span.input}`} className={index === state.selectedPier ? "selected" : undefined} onClick={() => setViewState({ ...state, selectedPier: index })}>
                        <td className="idx">{index + 1}</td>
                        <td className="name"><TextCell readOnly={!canEdit} className="pier-name" value={pier.name} onValue={(name) => change(setPier(state, index, { name }))} /></td>
                        {bySpan ? (
                          <td><NumberCell readOnly={!canEdit} value={pier.span} digits={3} empty="zero" onValue={(span) => change(setPier(state, index, { span }))} /></td>
                        ) : (
                          <td className="num">{fmt(laid.span || 0, 3)}</td>
                        )}
                        {bySpan ? (
                          <td className="num">{fmt(laid.km || 0, 3)}</td>
                        ) : (
                          <td><NumberCell readOnly={!canEdit} value={pier.km} digits={3} empty="zero" onValue={(km) => change(setPier(state, index, { km }))} /></td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {canEdit ? (
              <div className="apply-bar">
                <button type="button" onClick={() => { void commitProject() }}>Apply</button>
                <span className={unsaved && tab === "span" ? "save-state unsaved" : "save-state"}>{unsaved && tab === "span" ? "Unsaved changes" : "Saved"}</span>
              </div>
            ) : null}
          </div>
          <div className="pane canvas-pane">
            <div className="legend">Red centerline · blue pier name</div>
            <CanvasFrame
              ref={spanPlanRef}
              equal
              draw={(ctx, canvasView) => drawSpanPlan(ctx, canvasView, approved.applied ? view.appliedGeom : null, view.spanLayout.piers)}
              onFit={() => {
                const current = approvedRef.current
                if (!current?.applied) return
                const next = picture(current)
                const placed = next.spanLayout.piers.filter((pier: { x: number }) => Number.isFinite(pier.x))
                spanPlanRef.current?.fit(boundsOf([...(next.appliedGeom?.polyline || []), ...placed], 20))
                spanPlanRef.current?.draw()
              }}
            />
          </div>
          <div className="pane canvas-pane">
            <div className="legend">Pier global elevation</div>
            <CanvasFrame
              ref={spanProfileRef}
              equal={false}
              exaggeration={4}
              draw={(ctx, canvasView) => drawSpanProfile(ctx, canvasView, approved.applied ? view.appliedProfile : null, view.spanLayout.piers, approved.span.ip1)}
              onFit={() => {
                const current = approvedRef.current
                if (!current) return
                spanProfileRef.current?.fit(spanProfileBounds(current, picture(current)))
                spanProfileRef.current?.draw()
              }}
            />
          </div>
        </div>
      </section>

      <section className="page" hidden={mainMenu !== "preparation" || tab !== "segment"}>
        <div className="segment-layout">
          <div className="pane segment-form">
            <div className="segment-fields">
              <label htmlFor="seg-project">Project</label>
              <input id="seg-project" readOnly value={state.info.projectName || ""} />
              <label htmlFor="seg-package">Package</label>
              <input id="seg-package" readOnly value={state.info.packageName || ""} />
              <label htmlFor="seg-group">Piers</label>
              <select
                className="view-nav"
                id="seg-group"
                value={String(form.groupIndex || 0)}
                onChange={(event) => {
                  fit.current.segment = true
                  setViewState({ ...state, segment: { ...state.segment, group: Number(event.target.value) || 0 } }, "segment")
                }}
              >
                {labels.map((label, index) => (
                  <option key={index} value={String(index)}>{label}</option>
                ))}
              </select>
              <label htmlFor="seg-km">Kilometerage (m)</label>
              <input id="seg-km" readOnly value={selectedStart ? fmt(selectedStart.km, 3) : ""} />
              <label htmlFor="seg-bcm">BCM Length (m)</label>
              <input id="seg-bcm" readOnly value={fmt(selectedBcm, 3)} />
              <label htmlFor="seg-end-gap">End Gap (m)</label>
              <NumberCell
                readOnly={!canEdit}
                id="seg-end-gap"
                value={form.group.endGap ?? 0}
                digits={3}
                empty="zero"
                onValue={(endGap) => change(putGroup(state, form, { ...form.group, edited: form.group.edited, segments: form.segments.map((segment) => ({ ...segment })), endGap }), undefined, "segment")}
              />
            </div>
            <p className="note">Each BCM pier group has its own End Gap, saved independently using Apply. Method B applies the Gap at the first and final nodes only. Intermediate node stations are calculated from cumulative segment lengths. Check First on a casting reference node. Other nodes keep the local tangent until a reference is selected. Apply saves that choice for this BCM only.</p>
            {referenceNotes.map((note) => <p className="note" key={note}>{note}</p>)}
            {state.segment.gapReview ? <p className="note">{state.segment.gapReview}</p> : null}
            <div className="segment-length-title">
              <h2>Define Segment Length (m)</h2>
              {canEdit ? <button type="button" className="seg-add" onClick={() => change(addSegment(state))}>Add</button> : null}
              {canEdit ? <button type="button" className="seg-delete" onClick={() => change(removeSegment(state))}>Delete</button> : null}
            </div>
            <div className="table-wrap segment-length">
              <table>
                <thead>
                  <tr>
                    {SEGMENT_TABLE_COLUMNS.map((column) => (
                      <th key={column} className={column === "#" ? "idx" : column === "Segment Node Label" ? "name seg-label-head" : undefined}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {form.segments.map((segment: SegmentRow, index: number) => (
                    <tr key={nodeIds[index] || index} className={index === form.selected ? "selected" : undefined} onClick={() => setViewState(setGroup(state, { selected: index }), "segment")}>
                      <td className="idx">{index + 1}</td>
                      <td className={activeFirst.includes(nodeIds[index] || "") ? "seg-label seg-first" : "seg-label"}><TextCell readOnly={!canEdit} className="pier-name" value={segment.label} onValue={(label) => change(setSegment(state, index, { label }), undefined, "segment")} /></td>
                      {referenceCells(index)}
                      <td className="num">{fmt(draftLocalX[index], 3)}</td>
                      <td><NumberCell readOnly={!canEdit} value={segment.length} digits={3} empty="zero" onValue={(length) => change(setSegment(state, index, { length }), undefined, "segment")} /></td>
                    </tr>
                  ))}
                  {form.segments.length ? (
                    <tr key={nodeIds[form.segments.length]}>
                      <td className="idx">{form.segments.length + 1}</td>
                      <td className={activeFirst.includes(nodeIds[form.segments.length] || "") ? "seg-label seg-first" : "seg-label"}>
                        <TextCell
                          readOnly={!canEdit}
                          className="pier-name"
                          value={displayedFinalLabel(form.segments[form.segments.length - 1]?.label || "", form.group.finalLabel)}
                          onValue={(finalLabel) =>
                            change(
                              putGroup(state, form, {
                                ...form.group,
                                edited: form.group.edited,
                                segments: form.segments.map((segment) => ({ ...segment })),
                                finalLabel,
                              }),
                              undefined,
                              "segment",
                            )
                          }
                        />
                      </td>
                      {referenceCells(form.segments.length)}
                      <td className="num">{fmt(draftLocalX[draftLocalX.length - 1], 3)}</td>
                      <td className="num" />
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {canEdit ? (
              <div className="apply-bar">
                <button type="button" onClick={() => { void commitProject() }}>Apply</button>
                <span className={unsaved && tab === "segment" ? "save-state unsaved" : "save-state"}>{unsaved && tab === "segment" ? "Unsaved changes" : "Saved"}</span>
              </div>
            ) : null}
          </div>
          <div className="pane segment-tables">
            <div className="setting-out-coord-block piers-block">
              <div className="setting-out-coord-title"><h2>Piers Coordinate</h2></div>
              <div className="table-wrap setting-out piers">
              <table>
                <thead><tr><th className="name">Pier</th><th>X</th><th>Y</th><th>Z</th></tr></thead>
                <tbody>
                  {methodBApproved.piers.map((pier, index) => (
                    <tr key={`${pier.name}-${index}`}><td className="name">{pier.name}</td><td className="num">{fmt(pier.x, 4)}</td><td className="num">{fmt(pier.y, 4)}</td><td className="num">{fmt(pier.z, 4)}</td></tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
            <div className="setting-out-coord-block points-block">
              <div className="setting-out-coord-title"><h2>Control Points Coordinate</h2></div>
              <div className="table-wrap setting-out points">
              <table>
                <thead>
                  <tr>
                    <th className="idx" rowSpan={2}>#</th>
                    <th className="group so-center" colSpan={3}>Center</th>
                    <th className="group so-east" colSpan={3}>East</th>
                    <th className="group so-west" colSpan={3}>West</th>
                  </tr>
                  <tr>
                    <th className="so-center">X</th><th className="so-center">Y</th><th className="so-center">Z</th>
                    <th className="so-east">X</th><th className="so-east">Y</th><th className="so-east">Z</th>
                    <th className="so-west">X</th><th className="so-west">Y</th><th className="so-west">Z</th>
                  </tr>
                </thead>
                <tbody>
                  {methodBApproved.joints.map((joint: { center?: { x: number; y: number } | null; east?: { x: number; y: number } | null; west?: { x: number; y: number } | null; z: number | null }, index: number) => (
                    <tr key={index}>
                      <td className="idx">{index + 1}</td>
                      <td className="num">{fmt(joint.center?.x, 4)}</td><td className="num">{fmt(joint.center?.y, 4)}</td><td className="num">{fmt(joint.z, 4)}</td>
                      <td className="num">{fmt(joint.east?.x, 4)}</td><td className="num">{fmt(joint.east?.y, 4)}</td><td className="num">{fmt(joint.z, 4)}</td>
                      <td className="num">{fmt(joint.west?.x, 4)}</td><td className="num">{fmt(joint.west?.y, 4)}</td><td className="num">{fmt(joint.z, 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
          <div className="pane canvas-pane">
            <div className="legend">Plan</div>
            <div className="plan-canvas">
              <CanvasFrame
                ref={segmentPlanRef}
                equal
                draw={(ctx, canvasView) => drawSegmentPlan(ctx, canvasView, methodBApproved, view.selected)}
                onFit={() => {
                  const current = approvedRef.current
                  if (!current) return
                  const selectedIndex = stateRef.current?.segment.group ?? current.segment.group
                  segmentPlanRef.current?.fit(segmentPlanBounds(layoutForGroup(current, selectedIndex)))
                  segmentPlanRef.current?.draw()
                }}
              />
              {auth.showEngineeringExports ? <button
                className="export-dxf"
                type="button"
                disabled={!segmentPlanHasGeometry(methodBApproved)}
                title="Export the approved segment plan as DXF. Unapplied segment edits are not included."
                onClick={() => {
                  void guardExport("segment-plan-dxf", () => {
                    const draft = stateRef.current
                    const saved = approvedRef.current
                    if (!draft || !saved) return
                    const layout = layoutForGroup(saved, draft.segment.group)
                    const block = segmentPlanExportBlock(
                      segmentPlanHasGeometry(layout),
                      segmentPlanInputsDiffer(draft.segment.byGroup, saved.segment.byGroup),
                    )
                    if (block) {
                      setState({ ...draft, applyNote: block })
                      return
                    }
                    const file = segmentPlanDxf({
                      projectName: saved.info.projectName,
                      packageName: saved.info.packageName,
                      layout,
                      geom: picture(saved).appliedGeom,
                      offset: Number(saved.info.controlPointOffset) || 0,
                    })
                    if (file.error) {
                      setState({ ...draft, applyNote: file.error })
                      return
                    }
                    downloadSegmentPlan(file.filename, file.text)
                  }).catch((error: Error) => {
                    const draft = stateRef.current
                    if (draft) setState({ ...draft, applyNote: error.message })
                  })
                }}
              >
                Export DXF CAD File
              </button> : null}
            </div>
          </div>
          <div className="pane canvas-pane segment-elevation">
            <div className="legend">Vertical elevation</div>
            <p className="elevation-note">Schematic girder depth. Division lines use the approved segment X coordinates.</p>
            <SegmentElevation
              nodes={methodBApproved.nodes}
              piers={methodBApproved.piers}
              direction={methodBApproved.direction}
              bcmLength={methodBApproved.bcmLength}
            />
          </div>
        </div>
      </section>

      {mainMenu === "preparation" && tab === "deflection" ? <section className="page">
        <div className="deflection-layout">
          <div className="pane deflection-form">
            <div className="segment-fields">
              <label htmlFor="defl-project">Project</label>
              <input id="defl-project" readOnly value={state.info.projectName || ""} />
              <label htmlFor="defl-package">Package</label>
              <input id="defl-package" readOnly value={state.info.packageName || ""} />
              <label htmlFor="defl-group">Piers</label>
              <select
                className="view-nav"
                id="defl-group"
                value={String(deflectionGroupIndex)}
                onChange={(event) => {
                  setViewState({
                    ...state,
                    constructionDeflection: { ...state.constructionDeflection, group: Number(event.target.value) || 0 },
                  })
                }}
              >
                {labels.map((label, index) => (
                  <option key={index} value={String(index)}>
                    {label}
                  </option>
                ))}
              </select>
              <label htmlFor="defl-km">Kilometerage (m)</label>
              <input id="defl-km" readOnly value={deflectionView.frame.piers[0] ? fmt(deflectionView.frame.piers[0].km, 3) : ""} />
              <label htmlFor="defl-bcm">BCM Length (m)</label>
              <input id="defl-bcm" readOnly value={fmt(deflectionView.segmentLayout.bcmLength, 3)} />
            </div>
            <p className="note">
              Segment labels, X, and theoretical elevations come from the approved Method B nodes for this pier group. Node numbers and vertical deflections (mm) are entered here.
            </p>
            {deflectionReview ? <p className="note">{deflectionReview}</p> : null}
            {deflectionColumns.length ? (
              <ConstructionDeflectionTable
                readOnly={!canEdit}
                labels={deflectionColumns}
                localX={deflectionReference.localX}
                theoreticalElevations={deflectionReference.elevations}
                group={deflectionGroup}
                onChange={(group) =>
                  change(setDeflectionGroup(state, group, deflectionColumns, deflectionReference.ids, deflectionReference.legacyFinalLabel))
                }
              />
            ) : (
              <p className="note">Apply segment lengths on the Segment tab before entering construction stage deflections.</p>
            )}
            {canEdit ? (
              <div className="apply-bar">
                <button type="button" onClick={() => { void commitProject() }}>Apply</button>
                <span className={unsaved && tab === "deflection" ? "save-state unsaved" : "save-state"}>
                  {unsaved && tab === "deflection" ? "Unsaved changes" : "Saved"}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </section> : null}

      {mainMenu === "preparation" && tab === "control" ? <section className="page">
        <div className="control-line-layout">
          <div className="pane control-line-upper">
            <div className="segment-fields">
              <label htmlFor="ctrl-project">Project</label>
              <input id="ctrl-project" readOnly value={state.info.projectName || ""} />
              <label htmlFor="ctrl-package">Package</label>
              <input id="ctrl-package" readOnly value={state.info.packageName || ""} />
              <label htmlFor="ctrl-group">Piers</label>
              <select
                className="view-nav"
                id="ctrl-group"
                value={String(controlGroupIndex)}
                onChange={(event) => {
                  setViewState({
                    ...state,
                    controlLine: { ...state.controlLine, group: Number(event.target.value) || 0 },
                  })
                }}
              >
                {labels.map((label, index) => (
                  <option key={index} value={String(index)}>
                    {label}
                  </option>
                ))}
              </select>
              <label htmlFor="ctrl-km">Kilometerage (m)</label>
              <input id="ctrl-km" readOnly value={controlView.frame.piers[0] ? fmt(controlView.frame.piers[0].km, 3) : ""} />
              <label htmlFor="ctrl-bcm">BCM Length (m)</label>
              <input id="ctrl-bcm" readOnly value={fmt(controlView.segmentLayout.bcmLength, 3)} />
            </div>
            <p className="note">
              Segment labels, X, theoretical elevations, and node numbers come from the approved Segment and Construction Stage Deflection data for this BCM. Camber is entered here.
            </p>
            {controlTable.approvalMessage ? <p className="note">{controlTable.approvalMessage}</p> : null}
            {controlTable.review ? <p className="note">{controlTable.review}</p> : null}
            {controlReference.labels.length ? (
              <ControlLineTable
                readOnly={!canEdit}
                labels={controlTable.labels}
                ids={controlTable.ids}
                localX={controlTable.localX}
                elevations={controlTable.elevations}
                cambers={controlTable.cambers}
                nodeNumbers={controlTable.nodeNumbers}
                stages={controlTable.stages}
                surveyStages={controlTable.surveyStages}
                onCamber={(cambers) =>
                  change(withControlLineGroup(state, controlReference.bcmKey, controlGroupIndex, controlReference.ids, cambers))
                }
                onSurveyStage={(column, stage) =>
                  change(withControlLineSurveyStage(state, controlReference.bcmKey, controlGroupIndex, controlReference.ids, column, stage))
                }
              />
            ) : (
              <p className="note">Apply segment lengths on the Segment tab before entering camber.</p>
            )}
            {canEdit ? (
              <div className="apply-bar">
                <button
                  type="button"
                  onClick={() => {
                    if (!controlReference.ids.length) {
                      void commitProject()
                      return
                    }
                    const next = withControlLineGroup(
                      stateRef.current || state,
                      controlReference.bcmKey,
                      controlGroupIndex,
                      controlReference.ids,
                      controlTable.cambers,
                    )
                    stateRef.current = next
                    setState(next)
                    void commitProject()
                  }}
                >
                  Apply
                </button>
                <span className={unsaved && tab === "control" ? "save-state unsaved" : "save-state"}>
                  {unsaved && tab === "control" ? "Unsaved changes" : "Saved"}
                </span>
                {auth.canApproveBcBridge && !bridgeApproval ? (
                  <button type="button" className="bc-bridge-approve" onClick={() => askBcBridge("approve")}>
                    Approve BC Bridge
                  </button>
                ) : null}
                {auth.canApproveBcBridge && bridgeApproval ? (
                  <button type="button" className="bc-bridge-cancel" onClick={() => askBcBridge("revoke")}>
                    Cancel BC Approval
                  </button>
                ) : null}
                <span className={bridgeApproval ? "bc-bridge-status approved" : "bc-bridge-status pending"}>
                  {bridgeStatus}
                </span>
                {auth.canSetBcmVisibility ? (
                  <button type="button" className="bcm-hide" onClick={() => askVisibility(bcmHidden ? "restore" : "hide")}>
                    {bcmHidden ? "Restore to Casting & Survey" : "Hide from Casting & Survey"}
                  </button>
                ) : null}
                <span className={bcmHidden ? "bcm-visibility hidden" : "bcm-visibility shown"}>{visibilityStatus}</span>
              </div>
            ) : (
              <div className="bc-bridge-bar">
                <span className={bridgeApproval ? "bc-bridge-status approved" : "bc-bridge-status pending"}>
                  {bridgeStatus}
                </span>
                <span className={bcmHidden ? "bcm-visibility hidden" : "bcm-visibility shown"}>{visibilityStatus}</span>
              </div>
            )}
            {bcBridgeNote ? <p className="note">{bcBridgeNote}</p> : null}
          </div>
          <ControlLineGraph
            labels={controlTable.labels}
            localX={controlTable.localX}
            nodeNumbers={controlTable.nodeNumbers}
            stages={controlTable.stages}
            piers={controlLayout.piers.map((pier) => ({ name: pier.name, station: pier.station }))}
            direction={controlLayout.direction}
            bcmLength={controlLayout.bcmLength}
            preview={controlCamberPreview}
            approvalMessage={controlTable.approvalMessage}
          />
        </div>
      </section> : null}
      {mainMenu === "casting" && castingTab === "setting-out" ? <section className="page">
        <SettingOutPanel
          key={scopeKey}
          state={state}
          approved={approved}
          labels={layoutLabels}
          selection={selection}
          onState={panelState}
          onApply={() => { void commitProject() }}
          onNote={(message) => setState({ ...state, applyNote: message })}
        />
      </section> : null}
      {mainMenu === "casting" && castingTab === "erection" ? <section className="page">
        <ErectionSheetPanel
          key={scopeKey}
          state={state}
          approved={approved}
          labels={layoutLabels}
          selection={selection}
          onState={panelState}
        />
      </section> : null}
      {mainMenu === "casting" && castingTab === "form-traveller" ? <section className="page">
        <FormTravellerPanel
          key={scopeKey}
          state={state}
          approved={approved}
          labels={layoutLabels}
          selection={selection}
          onState={panelState}
          onApply={commitFormTraveller}
          onCommitApproval={commitCastingApproval}
        />
      </section> : null}
      {mainMenu === "cast-survey" ? <section className="page">
        <SurveySubmissionPanel
          key={scopeKey}
          state={state}
          approved={approved}
          labels={layoutLabels}
          selection={selection}
          onState={panelState}
          onSubmit={commitSurvey}
        />
      </section> : null}
      {visibilityPrompt ? (
        <div className="project-dialog-backdrop">
          <div className="project-dialog" role="dialog" aria-label={visibilityPrompt === "hide" ? "Hide from Casting and Survey" : "Restore to Casting and Survey"}>
            <h2>{visibilityPrompt === "hide" ? "Hide from Casting & Survey" : "Restore to Casting & Survey"}</h2>
            <p>
              {visibilityPrompt === "hide" ? "Hide" : "Restore"} Project {approved.info.projectName || "Untitled"}, Package{" "}
              {approved.info.packageName || ""}, BCM {pendingBridge.current?.bcmLabel || ""}. Saved geometry, casting approvals, and surveys stay in place.
            </p>
            <div className="project-dialog-actions">
              <button type="button" onClick={() => { void confirmVisibility() }}>
                {visibilityPrompt === "hide" ? "Hide from Casting & Survey" : "Restore to Casting & Survey"}
              </button>
              <button type="button" onClick={() => setVisibilityPrompt(null)}>
                Back
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {bcBridgePrompt ? (
        <div className="project-dialog-backdrop">
          <div className="project-dialog" role="dialog" aria-label={bcBridgePrompt === "approve" ? "Approve BC Bridge" : "Cancel BC Approval"}>
            <h2>{bcBridgePrompt === "approve" ? "Approve BC Bridge" : "Cancel BC Approval"}</h2>
            <p>
              {bcBridgePrompt === "approve" ? "Approve" : "Cancel approval for"} Project {approved.info.projectName || "Untitled"}, Package{" "}
              {approved.info.packageName || ""}, BCM {pendingBridge.current?.bcmLabel || ""}.
            </p>
            <div className="project-dialog-actions">
              <button type="button" onClick={() => { void confirmBcBridge() }}>
                {bcBridgePrompt === "approve" ? "Approve BC Bridge" : "Cancel BC Approval"}
              </button>
              <button type="button" onClick={() => setBcBridgePrompt(null)}>
                Back
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <footer id="status" hidden={mainMenu === "geometry"} className={warn ? "warn" : undefined}>
        <span>{parts.join("  ·  ")}</span>
        {remoteNote ? <button type="button" onClick={() => {
          const saved = approvedRef.current
          if (!saved) return
          setState(structuredClone(saved))
          setRemoteNote("")
        }}>Load approved data</button> : null}
      </footer>
    </div>
  )
}

function setPoint(state: AppState, index: number, field: keyof HPoint, value: number): AppState {
  return {
    ...state,
    importWarnings: [],
    horizontal: state.horizontal.map((point, i) => (i === index ? { ...point, [field]: value } : point)),
  }
}

function setVertical(state: AppState, index: number, field: "station" | "level" | "lvc", value: number): AppState {
  return {
    ...state,
    importWarnings: [],
    vertical: state.vertical.map((point, i) => (i === index ? { ...point, [field]: value } : point)),
  }
}

function addHorizontal(state: AppState): AppState {
  const pts = state.horizontal
  let point: HPoint
  if (pts.length < 2) {
    const last = pts[0] || { x: 0, y: 0, r: 0, cx: 0, cy: 0 }
    point = { x: last.x + 50, y: last.y, r: 0, cx: 0, cy: 0 }
  } else {
    const a = pts[pts.length - 2]
    const b = pts[pts.length - 1]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    point = {
      x: b.x + ((b.x - a.x) / len) * Math.min(50, len),
      y: b.y + ((b.y - a.y) / len) * Math.min(50, len),
      r: 0,
      cx: 0,
      cy: 0,
    }
  }
  const horizontal = [...pts, point]
  return { ...state, horizontal, selectedH: horizontal.length - 1 }
}

function addVertical(state: AppState): AppState {
  const last = state.vertical[state.vertical.length - 1] || { station: 0, level: 0, lvc: 0 }
  const vertical = [...state.vertical, { station: last.station + 20, level: last.level, lvc: 0 }]
  return { ...state, vertical, selectedV: vertical.length - 1 }
}

function removeAt(state: AppState, which: "horizontal" | "vertical", index: number): AppState {
  if (which === "horizontal") {
    const horizontal = state.horizontal.filter((_, i) => i !== Math.min(index, state.horizontal.length - 1))
    return { ...state, horizontal, selectedH: Math.max(0, index - 1) }
  }
  const vertical = state.vertical.filter((_, i) => i !== Math.min(index, state.vertical.length - 1))
  return { ...state, vertical, selectedV: Math.max(0, index - 1) }
}

function setPier(state: AppState, index: number, patch: Partial<{ name: string; span: number; km: number }>): AppState {
  return {
    ...state,
    span: {
      ...state.span,
      piers: state.span.piers.map((pier, i) => (i === index ? { ...pier, ...patch } : pier)),
    },
  }
}

function addPier(state: AppState): AppState {
  const piers = state.span.piers
  const last = piers[piers.length - 1] || { name: "P0", span: 0, km: state.span.ip1 }
  const next = [...piers, { name: `P${piers.length + 1}`, span: 0, km: last.km + (Number(last.span) || 0) }]
  return { ...state, selectedPier: next.length - 1, span: { ...state.span, piers: next } }
}

function removePier(state: AppState): AppState {
  if (state.span.piers.length <= 2) return state
  const index = Math.min(state.selectedPier, state.span.piers.length - 1)
  return {
    ...state,
    selectedPier: Math.max(0, index - 1),
    span: { ...state.span, piers: state.span.piers.filter((_, i) => i !== index) },
  }
}

function putGroup(state: AppState, view: ReturnType<typeof picture>, group: SegmentGroup): AppState {
  const indexKey = String(view.groupIndex || 0)
  const byGroup = {
    ...state.segment.byGroup,
    [view.key]: {
      edited: Boolean(group.edited),
      selected: Number(group.selected) || 0,
      segments: group.segments.map((segment) => ({ ...segment })),
      endGap: group.endGap == null || !Number.isFinite(Number(group.endGap)) ? null : Number(group.endGap),
      finalLabel: String(group.finalLabel || "").trim(),
      references: readReferences(group.references),
    },
  }
  if (indexKey !== view.key) delete byGroup[indexKey]
  return { ...state, segment: { ...state.segment, byGroup } }
}

function setGroup(state: AppState, patch: { selected?: number }): AppState {
  const view = picture(state)
  return putGroup(state, view, { ...view.group, selected: patch.selected ?? view.selected, segments: view.group.edited ? view.group.segments : view.seeded })
}

function setSegment(state: AppState, index: number, patch: Partial<SegmentRow>): AppState {
  const view = picture(state)
  const segments = (view.group.edited ? view.group.segments : view.seeded).map((segment, i) => (i === index ? { ...segment, ...patch } : { ...segment }))
  return putGroup(state, view, { ...view.group, edited: true, segments })
}

function addSegment(state: AppState): AppState {
  const view = picture(state)
  const segments = [...(view.group.edited ? view.group.segments : view.seeded).map((segment) => ({ ...segment })), { label: nextSegmentLabel(view.group.edited ? view.group.segments : view.seeded), length: 0 }]
  return putGroup(state, view, { ...view.group, edited: true, selected: segments.length - 1, segments })
}

function removeSegment(state: AppState): AppState {
  const view = picture(state)
  const segments = (view.group.edited ? view.group.segments : view.seeded).map((segment) => ({ ...segment }))
  if (segments.length <= 1) return state
  const index = Math.min(view.selected, segments.length - 1)
  const next = segments.filter((_, i) => i !== index)
  return putGroup(state, view, {
    ...view.group,
    edited: true,
    selected: Math.max(0, index - 1),
    segments: next,
    references: remapReferencesAfterDelete(view.group.references, index, segments.length),
  })
}

function setNodeReference(state: AppState, nodeIndex: number, patch: { first?: boolean; assign?: string }): AppState {
  const view = picture(state)
  const segments = (view.group.edited ? view.group.segments : view.seeded).map((segment) => ({ ...segment }))
  const count = segments.length + 1
  const id = nodeStorageId(view.key, nodeIndex, count)
  const references = readReferences(view.group.references)
  let first = [...references.first]
  const assign = { ...references.assign }
  if (patch.first === true) {
    if (!first.includes(id)) first.push(id)
    delete assign[id]
  } else if (patch.first === false) {
    first = first.filter((item) => item !== id)
  }
  if (patch.assign !== undefined) {
    if (!patch.assign) delete assign[id]
    else assign[id] = patch.assign
  }
  return putGroup(state, view, { ...view.group, edited: true, segments, references: { first, assign } })
}
