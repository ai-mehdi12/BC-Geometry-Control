import type { FtTriple } from "@/lib/form-traveller"
import { FormTravellerFigure } from "@/components/geometry/FormTravellerFigure"

const POINTS = [
  { key: "west", name: "A" },
  { key: "center", name: "B" },
  { key: "east", name: "C" },
] as const

function cell(value: number | null) {
  return value == null || !Number.isFinite(value) ? "" : value.toFixed(4)
}

const PLAN_POINTS = [
  { x: 70, name: "A", side: "West" },
  { x: 180, name: "B", side: "Center" },
  { x: 290, name: "C", side: "East" },
] as const

export function FormSettingSheet({
  pier,
  segment,
  date,
  approved,
  existingLabel,
  nextLabel,
  x,
  y,
  z,
  preview = false,
  showTravellerDrawing = true,
}: {
  pier: string
  segment: string
  date: string
  approved: boolean
  existingLabel: string
  nextLabel: string
  x: FtTriple
  y: FtTriple
  z: FtTriple
  /** Screen preview on F/T Setting Target. Does not affect the exported PDF. */
  preview?: boolean
  /** On-screen preview can show the drawing in the middle panel instead. */
  showTravellerDrawing?: boolean
}) {
  return (
    <section className={preview ? "ft-coordinate ft-coordinate-preview" : "ft-coordinate"} aria-label="Form setting coordinate sheet">
      <h2>FORM SETTING COORDINATE</h2>
      <p className={approved ? "ft-coordinate-status approved" : "ft-coordinate-status draft"}>
        {approved ? "APPROVED FOR CASTING" : "DRAFT - NOT APPROVED FOR CASTING"}
      </p>
      <div className="ft-coordinate-meta">
        <label>
          <span>Pier</span>
          <strong>{pier}</strong>
        </label>
        <label>
          <span>SEG. No.</span>
          <strong>{segment}</strong>
        </label>
        <label>
          <span>Date</span>
          <strong>{date}</strong>
        </label>
      </div>
      {showTravellerDrawing ? (
        <div className={preview ? "ft-coordinate-drawing" : "ft-coordinate-illustrations"}>
          <FormTravellerFigure existingLabel={existingLabel} nextLabel={nextLabel} />
        </div>
      ) : null}
      <svg className="ft-coordinate-plan" viewBox="0 0 360 168" role="img" aria-label={`New cast segment ${segment} with control points A West, B Center, and C East.`}>
        <rect x="18" y="42" width="324" height="110" fill="#fff" stroke="#1c1c1c" strokeWidth="1.4" />
        {PLAN_POINTS.map((point) => (
          <g key={point.name}>
            <text x={point.x} y="28" textAnchor="middle" fontSize="14" fontWeight="700" fill="#1c1c1c">{point.name}</text>
            <rect x={point.x - 4} y="38" width="8" height="8" fill="#2e7d32" />
            <text x={point.x} y="62" textAnchor="middle" fontSize="12" fill="#1c1c1c">{point.side}</text>
          </g>
        ))}
        <text x="30" y="96" fontSize="14" fontWeight="700" fill="#1565c0">{`NEW CAST - ${segment}`}</text>
        {preview ? <text x="332" y="146" textAnchor="end" fontSize="13" fontWeight="700" fill="#c62828">Before Concreting</text> : null}
        <g fill="none" stroke="#1c1c1c" strokeWidth="1.2">
          <line x1="180" y1="136" x2="180" y2="114" />
          <polyline points="176,120 180,114 184,120" />
          <line x1="180" y1="136" x2="206" y2="136" />
          <polyline points="200,132 206,136 200,140" />
        </g>
        <text x="184" y="112" fontSize="11" fill="#1c1c1c">X</text>
        <text x="208" y="140" fontSize="11" fill="#1c1c1c">Y</text>
      </svg>
      <div className="ft-coordinate-values">
      <h3>SETTING-OUT VALUES</h3>
      <table className="ft-coordinate-table">
        <thead>
          <tr>
            <th>CP</th>
            <th>X (m)</th>
            <th>Y (m)</th>
            <th>Z (m)</th>
          </tr>
        </thead>
        <tbody>
          {POINTS.map((point) => (
            <tr key={point.name}>
              <th>{point.name}</th>
              <td>{cell(x[point.key])}</td>
              <td>{cell(y[point.key])}</td>
              <td>{cell(z[point.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="ft-coordinate-sign-label">CONFIRMED BY:</p>
      <div className="ft-coordinate-signs">
        {["ENVICO", "SURVEY", "CHECK"].map((name) => (
          <div key={name}>
            <span>{name}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
