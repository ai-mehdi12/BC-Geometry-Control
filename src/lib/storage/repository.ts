/**
 * Saved project shape from localStorage key bc-geometry-alignment-v2
 * and data/project.json. Field names stay as they are.
 * No database client is wired in this increment.
 */
export interface ProjectRecord {
  info: {
    projectName?: string
    packageName?: string
    description?: string
    girderDepth?: number
    controlPointOffset?: number
    formSupport?: number
    epoxy?: number
  }
  horizontal: Array<Record<string, number>>
  vertical: Array<{ station: number; level: number; lvc: number }>
  showCircles: boolean
  span: {
    offset: number
    dist: number
    ip1: number
    input: string
    piers: Array<{ name: string; span: number; km: number }>
  }
  segment: {
    gapStart: number
    gapEnd: number
    group: number
    gapReview?: string
    byGroup: Record<
      string,
      {
        edited: boolean
        selected: number
        segments: Array<{ label: string; length: number }>
        endGap?: number | null
        finalLabel?: string
        references?: {
          first: string[]
          assign: Record<string, string>
        }
      }
    >
  }
  settingOut?: {
    group: number
    byGroup: Record<string, { adjustmentMm: number }>
  }
  controlLine?: {
    group: number
    byGroup: Record<
      string,
      {
        nodes: Array<{ id: string; camber: number | null }>
      }
    >
  }
  constructionDeflection?: {
    group: number
    byGroup: Record<
      string,
      {
        nodes: Array<{ id?: string; label: string; nodeNumber: number | null }>
        stages: Array<{ name: string; deflections: Array<number | null> }>
      }
    >
  }
  applied: {
    horizontal: Array<Record<string, number>>
    vertical: Array<{ station: number; level: number; lvc: number }>
  } | null
}

/** Later Supabase storage will implement this. Increment 1 does not load or save. */
export interface ProjectRepository {
  load(): Promise<ProjectRecord | null>
  save(record: ProjectRecord): Promise<void>
}
