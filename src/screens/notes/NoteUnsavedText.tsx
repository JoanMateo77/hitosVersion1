import { itemsToLines } from '@/domain/notes'
import type { NoteDraft } from '@/lib/noteDraft'

/**
 * Texto de un guardado fallido sobre una versión que ya cambió. Se enseña
 * entero para que la elección no sea a ciegas y se pueda copiar.
 */
export function NoteUnsavedText({
  draft,
  onRecover,
  onDiscard,
}: Readonly<{
  draft: NoteDraft
  onRecover: () => void
  onDiscard: () => void
}>) {
  const text = [draft.title, draft.items ? itemsToLines(draft.items) : draft.body]
    .filter((part) => part.trim() !== '')
    .join('\n')

  return (
    <div className="alert alert--warn note-unsaved">
      <p role="alert">
        <strong>Hay texto sin guardar de esta nota</strong> y la nota cambió después. Abajo ves la versión actual.
      </p>
      <section className="note-unsaved__text" aria-label="Texto sin guardar" tabIndex={0}>
        {text || 'Habías borrado todo el contenido.'}
      </section>
      <p>Si lo recuperas, reemplaza la versión actual.</p>
      <div className="note-unsaved__actions">
        <button type="button" className="btn btn--primary btn--sm" onClick={onRecover}>
          Recuperar texto
        </button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={onDiscard}>
          Descartarlo
        </button>
      </div>
    </div>
  )
}
