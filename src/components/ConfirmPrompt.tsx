/** Confirmación dentro de la pantalla antes de perder algo escrito. */
export function ConfirmPrompt({
  title,
  detail,
  keepLabel,
  discardLabel,
  onKeep,
  onDiscard,
}: Readonly<{
  title: string
  detail?: string
  keepLabel: string
  discardLabel: string
  onKeep: () => void
  onDiscard: () => void
}>) {
  return (
    <div className="discard" role="alertdialog" aria-label={title}>
      <p className="discard__text">{title}</p>
      {detail && <p className="discard__detail small">{detail}</p>}
      <div className="discard__actions">
        <button type="button" className="btn btn--secondary" autoFocus onClick={onKeep}>
          {keepLabel}
        </button>
        <button type="button" className="btn--danger-link" onClick={onDiscard}>
          {discardLabel}
        </button>
      </div>
    </div>
  )
}
