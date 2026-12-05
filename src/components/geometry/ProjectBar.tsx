"use client"

function ProjectBarIcon({ name }: { name: "folder-open" | "plus" }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === "folder-open" ? (
        <>
          <path d="M4 8h5l2 2h9v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
          <path d="M4 8V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2" />
        </>
      ) : (
        <>
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </>
      )}
    </svg>
  )
}

export type ProjectCatalogItem = {
  id: string
  name: string
  packageName: string
  createdAt: string
  updatedAt: string
}

type Props = {
  variant?: "survey"
  title?: string
  projectName: string
  packageName: string
  catalog: ProjectCatalogItem[]
  note: string
  open: boolean
  create: boolean
  confirm: boolean
  draftName: string
  draftPackage: string
  onDraftName: (value: string) => void
  onDraftPackage: (value: string) => void
  onShowOpen: () => void
  onShowCreate: () => void
  onClose: () => void
  onOpen: (id: string) => void
  onCreate: () => void
  onStay: () => void
  onDiscard: () => void
  showActions?: boolean
  allowCreate?: boolean
}

export function ProjectBar({
  variant,
  title,
  projectName,
  packageName,
  catalog,
  note,
  open,
  create,
  confirm,
  draftName,
  draftPackage,
  onDraftName,
  onDraftPackage,
  onShowOpen,
  onShowCreate,
  onClose,
  onOpen,
  onCreate,
  onStay,
  onDiscard,
  showActions = true,
  allowCreate = true,
}: Props) {
  return (
    <>
      {variant === "survey" ? (
        <div className="survey-topbar">
          <strong>{title || "Survey Submission"}</strong>
          <span className="survey-topbar-sep" />
          <span className="survey-topbar-project">Project: <b>{projectName || "—"}</b> / <b>{packageName || "—"}</b></span>
          {showActions ? (
            <span className="survey-topbar-actions">
              <button type="button" onClick={onShowOpen}>Open Existing</button>
              {allowCreate ? <button type="button" onClick={onShowCreate}>Create New</button> : null}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="project-bar">
          <span className="current">
            Current Project: {projectName || "Untitled"} | Package: {packageName || "—"}
          </span>
          {showActions ? (
            <div className="project-bar-actions">
              <button type="button" className="project-bar-open" onClick={onShowOpen}>
                <ProjectBarIcon name="folder-open" />
                <span>Open Project</span>
              </button>
              {allowCreate ? (
                <button type="button" className="project-bar-create" onClick={onShowCreate}>
                  <ProjectBarIcon name="plus" />
                  <span>Create New Project</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
      {showActions && open ? (
        <div className="project-dialog-backdrop" onClick={onClose}>
          <div className="project-dialog" role="dialog" aria-label="Open existing project" onClick={(event) => event.stopPropagation()}>
            <h2>Open Existing</h2>
            {catalog.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Package</th>
                    <th>Last Modified</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name}</td>
                      <td>{item.packageName}</td>
                      <td>{formatSavedAt(item.updatedAt)}</td>
                      <td>
                        <button type="button" className="project-list-open" onClick={() => onOpen(item.id)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="note">No saved projects exist yet.</p>
            )}
            {note ? <p className="note">{note}</p> : null}
            <div className="project-dialog-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {showActions && create ? (
        <div className="project-dialog-backdrop" onClick={onClose}>
          <div className="project-dialog" role="dialog" aria-label="Create new project" onClick={(event) => event.stopPropagation()}>
            <h2>Create New</h2>
            <label htmlFor="new-project-name">Project Name</label>
            <input id="new-project-name" value={draftName} onChange={(event) => onDraftName(event.target.value)} />
            <label htmlFor="new-package-name">Package Name</label>
            <input id="new-package-name" value={draftPackage} onChange={(event) => onDraftPackage(event.target.value)} />
            {note ? <p className="note">{note}</p> : null}
            <div className="project-dialog-actions">
              <button type="button" onClick={onCreate}>
                Create
              </button>
              <button type="button" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {confirm ? (
        <div className="project-dialog-backdrop">
          <div className="project-dialog" role="dialog" aria-label="Unsaved project changes">
            <h2>Unapproved edits</h2>
            <p>This project has edits that have not been applied. Stay here, or discard those edits and continue.</p>
            <div className="project-dialog-actions">
              <button type="button" onClick={onStay}>
                Stay
              </button>
              <button type="button" onClick={onDiscard}>
                Discard and continue
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function formatSavedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleString()
}
