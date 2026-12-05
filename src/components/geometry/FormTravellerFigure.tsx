function markFont(label: string) {
  if (label.length > 8) return { fontSize: 10 }
  if (label.length > 5) return { fontSize: 11 }
  if (label.length > 3) return { fontSize: 12 }
  return undefined
}

/** Form-traveller illustration with joint labels (screen only; PDF uses embedded image). */
export function FormTravellerFigure({
  existingLabel,
  nextLabel,
  className,
}: {
  existingLabel: string
  nextLabel: string
  className?: string
}) {
  return (
    <figure className={className ? `ft-figure ${className}` : "ft-figure"}>
      <img src="/form-traveller.png?v=2" alt="Form traveller between the constructed segment and the next segment." />
      {existingLabel ? (
        <span className="ft-mark ft-mark-existing" style={markFont(existingLabel)}>{existingLabel}</span>
      ) : null}
      <span className="ft-mark ft-mark-next" style={markFont(nextLabel)}>{nextLabel}</span>
    </figure>
  )
}