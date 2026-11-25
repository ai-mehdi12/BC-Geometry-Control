const MARKS = [
  { x: 86, name: "A", side: "West" },
  { x: 512, name: "B", side: "Center" },
  { x: 940, name: "C", side: "East" },
] as const

export function BoxGirderSurveyDiagram({ segment }: { segment: string }) {
  const label = segment || "—"
  return (
    <svg
      className="survey-girder"
      viewBox="0 -64 1024 500"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Single-cell box girder for segment ${label}, with control points A West, B Center, and C East.`}
    >
      <path
        fill="#E8F1FC"
        stroke="#102C52"
        strokeWidth="4"
        strokeLinejoin="miter"
        strokeMiterlimit="2"
        d="M6.5 22.5 H1017.5 V43 H922 L802 74 V430.5 H222 V74 L102 43 H6.5 Z"
      />
      <path
        fill="#fff"
        stroke="#102C52"
        strokeWidth="4"
        strokeLinejoin="miter"
        strokeMiterlimit="2"
        d="M390 43 H634 L749.5 74 V368 L732 385 H292 L274.5 368 V74 L390 43 Z"
      />
      <text x="512" y="230" textAnchor="middle" fill="#102C52" fontSize="32" fontWeight="700" fontFamily="Segoe UI, Tahoma, sans-serif">
        {label}
      </text>
      {MARKS.map((mark) => (
        <g key={mark.name}>
          <text x={mark.x} y="-30" textAnchor="middle" fill="#102C52" fontSize="26" fontWeight="700" fontFamily="Segoe UI, Tahoma, sans-serif">{mark.name}</text>
          <text x={mark.x} y="-8" textAnchor="middle" fill="#102C52" fontSize="18" fontWeight="600" fontFamily="Segoe UI, Tahoma, sans-serif">({mark.side})</text>
          <rect x={mark.x - 8} y="10" width="16" height="16" fill="#22A447" />
        </g>
      ))}
    </svg>
  )
}
