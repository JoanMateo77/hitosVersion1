/** Algo no cargó, con lo que ya había en pantalla intacto: aviso y "Reintentar". */
export function LoadError({ message, onRetry }: Readonly<{ message: string; onRetry: () => void }>) {
  return (
    <div className="alert alert--warn" role="alert">
      <div className="row row--between">
        <span>{message}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>
          Reintentar
        </button>
      </div>
    </div>
  )
}
