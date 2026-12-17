"use client"

import { packagesFor, projectNames, type ScopeRecord } from "@/lib/project-scope"

export type ProjectSelection = {
  catalog: ScopeRecord[]
  projectName: string
  packageName: string
  bcmIndex: number | null
  bcmLabels: string[]
  /** Original pier-group indexes. Present when the dropdown hides unapproved BCMs. */
  bcmOptions?: { index: number; label: string }[]
  notice: string | null
  onProject: (name: string) => void
  onPackage: (packageName: string) => void
  onBcm: (index: number) => void
}

export function SavedProjectFields({ idPrefix, selection }: { idPrefix: string; selection: ProjectSelection }) {
  const { catalog, projectName, packageName, bcmIndex, bcmLabels, bcmOptions, onProject, onPackage, onBcm } = selection
  const names = projectNames(catalog)
  const packages = packagesFor(catalog, projectName)
  const projectValue = names.includes(projectName) ? projectName : ""
  const packageValue = packages.some((item) => item.packageName === packageName) ? packageName : ""
  const options = bcmOptions ?? bcmLabels.map((label, index) => ({ index, label }))
  const bcmValue = options.some((option) => option.index === bcmIndex) ? String(bcmIndex) : ""
  return (
    <>
      <label htmlFor={`${idPrefix}-project`}>Project</label>
      <select className="view-nav" id={`${idPrefix}-project`} value={projectValue} onChange={(event) => { if (event.target.value) onProject(event.target.value) }}>
        <option value="">{names.length ? "Select a project" : "No saved projects"}</option>
        {names.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>
      <label htmlFor={`${idPrefix}-package`}>Package</label>
      <select className="view-nav" id={`${idPrefix}-package`} value={packageValue} disabled={!projectValue} onChange={(event) => { if (event.target.value) onPackage(event.target.value) }}>
        <option value="">{projectValue ? "Select a package" : "Select a project first"}</option>
        {packages.map((item) => (
          <option key={item.id} value={item.packageName}>{item.packageName}</option>
        ))}
      </select>
      <label htmlFor={`${idPrefix}-group`}>BCM</label>
      <select
        className="view-nav"
        id={`${idPrefix}-group`}
        value={bcmValue}
        disabled={!packageValue || !options.length}
        onChange={(event) => { if (event.target.value !== "") onBcm(Number(event.target.value)) }}
      >
        <option value="">{options.length ? "Select a BCM" : "No BCM groups"}</option>
        {options.map((option) => (
          <option key={`${option.label}:${option.index}`} value={String(option.index)}>{option.label}</option>
        ))}
      </select>
    </>
  )
}
