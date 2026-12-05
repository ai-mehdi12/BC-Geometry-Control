import { bridgeElevationFigure, type ElevationPoint, type SegmentElevationInput } from "@/lib/segment-elevation"

const NAVY = "#17365D"
const FILL = "#E4EFF9"
const DIVISION = "#8E99A4"
const CENTERLINE = "#5E6A75"
const PIER_FILL = "#EEF2F6"

function pathOf(points: ElevationPoint[], close = false) {
  const body = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ")
  return close ? `${body} Z` : body
}

function divisionTitle(labels: string[], station: number) {
  const names = labels.join(", ")
  const stationText = `X ${station.toFixed(3)} m`
  return names ? `${names} · ${stationText}` : stationText
}

export function SegmentElevation(input: SegmentElevationInput) {
  const figure = bridgeElevationFigure(input)
  if (!figure) {
    return (
      <svg className="elevation-svg" viewBox="0 0 1100 180" role="img" aria-label="Vertical elevation">
        <rect width="1100" height="180" fill="#fff" />
        <text x="550" y="94" textAnchor="middle" fill={NAVY} fontSize="14" fontFamily="Segoe UI, sans-serif">
          Apply the alignment to draw the vertical elevation.
        </text>
      </svg>
    )
  }
  return (
    <svg className="elevation-svg" viewBox={`0 0 ${figure.width} ${figure.height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Vertical elevation of the selected BCM">
      <rect width={figure.width} height={figure.height} fill="#fff" />
      {figure.piers.map((pier) => (
        <path key={`pier-${pier.label.x}-${pier.name}`} d={pathOf(pier.outline, true)} fill={PIER_FILL} stroke={NAVY} strokeWidth="1.1" vectorEffect="non-scaling-stroke" />
      ))}
      <path d={pathOf(figure.girder, true)} fill={FILL} stroke={NAVY} strokeWidth="1.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <line x1={figure.slab.x1} y1={figure.slab.y} x2={figure.slab.x2} y2={figure.slab.y} stroke={NAVY} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {figure.divisions.map((division) => (
        <g key={`division-${division.x}`}>
          <title>{divisionTitle(division.labels, division.station)}</title>
          <line x1={division.x} y1={division.y1} x2={division.x} y2={division.y2} stroke="transparent" strokeWidth="8" />
          <line x1={division.x} y1={division.y1} x2={division.x} y2={division.y2} stroke={DIVISION} strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        </g>
      ))}
      {figure.piers.map((pier) => (
        <g key={`center-${pier.label.x}-${pier.name}`}>
          {pier.centerline.map((line) => (
            <line key={`${line.y1}-${line.y2}`} x1={line.x} y1={line.y1} x2={line.x} y2={line.y2} stroke={CENTERLINE} strokeWidth="1" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      ))}
      {figure.spans.map((span) => (
        <text key={span.label + span.x} x={span.x} y={span.y} textAnchor="middle" fill={NAVY} fontSize="13" fontWeight="700" fontFamily="Segoe UI, sans-serif" letterSpacing="0.06em">
          {span.label}
        </text>
      ))}
      {figure.piers.map((pier) => (
        <text key={`name-${pier.label.x}-${pier.name}`} x={pier.label.x} y={pier.label.y} textAnchor="middle" fill={NAVY} fontSize="13" fontWeight="700" fontFamily="Segoe UI, sans-serif">
          {pier.name}
        </text>
      ))}
    </svg>
  )
}
