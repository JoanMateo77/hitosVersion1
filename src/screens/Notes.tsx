import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSession } from '@/app/session'
import type { Goal, NicheId, Note } from '@/lib/types'
import { listNotes } from '@/services/notes'
import { useOnAppReturn } from '@/hooks/useOnAppReturn'
import { listGoals } from '@/services/goals'
import { searchNotes, visibleNotes, type NoteView } from '@/domain/notes'
import { LoadError } from '@/components/LoadError'
import { SkeletonList } from '@/components/Skeleton'
import { IconArchive, IconChecklist, IconNote, IconPlus, IconSearch } from '@/components/icons'
import { NicheIcon } from '@/components/NicheGlyph'
import { nicheAccent } from '@/lib/nicheAccent'
import { NoteSheet } from '@/screens/notes/NoteSheet'
import { reconcileNewDrafts } from '@/screens/notes/useNoteSave'
import { NoteRow } from '@/screens/notes/NoteRow'
import { NoteUnsavedText } from '@/screens/notes/NoteUnsavedText'
import { useOrphanDraft } from '@/screens/notes/useOrphanDraft'
import { useCardToggle } from '@/screens/notes/useCardToggle'
import { useNoteQuickActions } from '@/screens/notes/useNoteQuickActions'
import { noteArea, noteErrorMessage, notePlaceLabel, noteTone } from '@/screens/notes/noteUi'
import '@/styles/notes.css'

/**
 * Pantalla Notas (/notas): captura rápida estilo Keep. Todo cae en la Bandeja
 * y se ordena cuando se quiera (Metas, Áreas, Ideas). Las fijadas van arriba.
 * Desde la hoja de una nota se mueve, se archiva o se convierte en acción.
 */

/** Vistas del segmentado. Archivadas va aparte (botón de la cabecera):
 * cinco opciones no caben a 320 px sin cortar palabras. */
const TABS: { id: Exclude<NoteView, 'archived'>; label: string }[] = [
  { id: 'inbox', label: 'Bandeja' },
  { id: 'goals', label: 'Metas' },
  { id: 'areas', label: 'Áreas' },
  { id: 'ideas', label: 'Ideas' },
]
const VIEW_IDS: ReadonlySet<string> = new Set<NoteView>([...TABS.map((t) => t.id), 'archived'])

const EMPTY: Record<NoteView, { title: string; text: string }> = {
  inbox: {
    title: 'Tu bandeja está vacía',
    text: 'Anota lo que tengas en mente. Aquí cae todo y lo ordenas cuando quieras.',
  },
  goals: {
    title: 'Ninguna nota en tus metas',
    text: 'Abre una nota y toca su lugar, arriba, para llevarla a una meta.',
  },
  areas: {
    title: 'Ninguna nota en tus áreas',
    text: 'Abre una nota y toca su lugar, arriba, para llevarla a un área.',
  },
  ideas: {
    title: 'Sin ideas guardadas',
    text: 'Mueve aquí lo que algún día quieras hacer, para que no ocupe la bandeja.',
  },
  archived: {
    title: 'Nada archivado',
    text: 'Las notas que archives o conviertas en acción quedan aquí.',
  },
}

/** Grupo de la vista Metas / Áreas: una meta o un área con sus notas. */
interface NoteGroup {
  key: string
  label: string
  area: NicheId | null
  /** Color del disco: el propio de la meta si lo eligió, si no el del área. */
  tone: NicheId | null
  notes: Note[]
}

/** Agrupa por meta o por área conservando el orden (fijadas y recientes primero). */
function groupNotes(list: Note[], goals: Goal[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>()
  for (const note of list) {
    const key = note.goalId ?? note.area ?? 'sin-lugar'
    const group = groups.get(key)
    if (group) group.notes.push(note)
    else
      groups.set(key, {
        key,
        label: notePlaceLabel(note, goals),
        area: noteArea(note, goals),
        tone: noteTone(note, goals),
        notes: [note],
      })
  }
  return [...groups.values()]
}

/** La vista vive en ?vista= para sobrevivir a ir y volver. */
function readView(value: string | null): NoteView {
  return value !== null && VIEW_IDS.has(value) ? (value as NoteView) : 'inbox'
}

/** Hoja abierta: una nota existente o una nueva (null), que puede nacer como lista. */
type SheetState = { note: Note | null; asList?: boolean; goalId?: string | null } | null

/** ?nueva=nota|lista: accesos directos del ícono de la app. */
function readNew(value: string | null): SheetState {
  if (value === 'nota') return { note: null }
  if (value === 'lista') return { note: null, asList: true }
  return null
}

export function Notes() {
  const { userId } = useSession()
  const [params, setParams] = useSearchParams()
  const view = readView(params.get('vista'))
  /** null = buscador cerrado. */
  const [search, setSearch] = useState<string | null>(null)
  const query = search ?? ''
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [goals, setGoals] = useState<Goal[]>([])
  const [goalsLoaded, setGoalsLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetState>(null)
  // La hoja abierta ahora: un "Deshacer" que llega con la hoja ya cerrada no
  // debe marcar como recién creada una tarjeta que no lo es.
  const sheetRef = useRef<SheetState>(null)
  useEffect(() => {
    sheetRef.current = sheet
  }, [sheet])
  /** Nota creada en la hoja abierta; al cerrarla, su tarjeta entra animada. */
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [freshId, setFreshId] = useState<string | null>(null)

  // El acceso directo abre la hoja (también con Notas ya abierta) una vez: el
  // parámetro se quita para que volver o recargar no la abra de nuevo.
  const requested = params.get('nueva')
  const [handledNew, setHandledNew] = useState<string | null>(null)
  if (requested !== handledNew) {
    setHandledNew(requested)
    const opened = readNew(requested)
    if (opened) setSheet(opened)
  }
  useEffect(() => {
    if (requested === null) return
    const next = new URLSearchParams(params)
    next.delete('nueva')
    setParams(next, { replace: true })
  }, [requested, params, setParams])

  // Al volver a la app se recarga (reload): otro dispositivo pudo cambiar las
  // notas, y abrir una versión vieja y guardarla pisaría esos cambios.
  const [reload, setReload] = useState(0)
  useOnAppReturn(() => setReload((n) => n + 1))

  useEffect(() => {
    let active = true
    Promise.all([listNotes(userId), listGoals(userId).catch(() => null)])
      .then(([loadedNotes, loadedGoals]) => {
        if (!active) return
        reconcileNewDrafts(userId, loadedNotes)
        setNotes(loadedNotes)
        setGoals(loadedGoals ?? [])
        setGoalsLoaded(loadedGoals !== null)
        setLoadError(null)
      })
      .catch((err: unknown) => {
        if (active) setLoadError(noteErrorMessage(err, 'No se pudieron cargar tus notas.'))
      })
    return () => {
      active = false
    }
  }, [userId, reload])

  const shown = useMemo(() => visibleNotes(notes ?? [], view, ''), [notes, view])
  const found = useMemo(() => searchNotes(notes ?? [], query), [notes, query])
  const inboxCount = useMemo(() => visibleNotes(notes ?? [], 'inbox', '').length, [notes])
  const pinned = shown.filter((n) => n.pinned)
  const others = shown.filter((n) => !n.pinned)

  function selectView(next: NoteView) {
    setSwiped(null)
    const nextParams = new URLSearchParams(params)
    nextParams.set('vista', next)
    setParams(nextParams, { replace: true })
  }

  const upsert = useCallback((note: Note) => {
    setNotes((prev) => {
      const list = prev ?? []
      return list.some((n) => n.id === note.id)
        ? list.map((n) => (n.id === note.id ? note : n))
        : [note, ...list]
    })
  }, [])
  const toggleItem = useCardToggle(upsert)
  const { togglePin, setArchived } = useNoteQuickActions(upsert)
  const [swiped, setSwiped] = useState<string | null>(null)

  const { orphan, recover, discard } = useOrphanDraft(notes, sheet !== null)

  function recoverOrphan() {
    // Sin la lista de metas no se sabe si la suya sigue: se conserva.
    const gone = goalsLoaded && !goals.some((g) => g.id === orphan?.goalId)
    const target = gone ? null : (orphan?.goalId ?? null)
    if (recover(target)) setSheet({ note: null, goalId: target })
  }

  function closeSheet() {
    setFreshId(createdId)
    setCreatedId(null)
    setSheet(null)
  }

  function remove(id: string) {
    setNotes((prev) => (prev ?? []).filter((n) => n.id !== id))
  }

  const grouped = view === 'goals' || view === 'areas'
  const searching = search !== null
  const typed = query.trim() !== ''
  const empty = EMPTY[view]

  const renderList = (list: Note[], withPlace = true) => (
    <ul className="notes-list">
      {list.map((note) => (
        <li key={note.id}>
          <NoteRow
            note={note}
            goals={goals}
            withPlace={withPlace}
            fresh={note.id === freshId}
            open={swiped === note.id}
            onOpenChange={(next) => setSwiped((cur) => (next ? note.id : cur === note.id ? null : cur))}
            onPin={() => togglePin(note)}
            onArchive={() => setArchived(note, note.archivedAt === null)}
            onOpen={() => setSheet({ note })}
            onToggleItem={(index) => toggleItem(note, index)}
          />
        </li>
      ))}
    </ul>
  )

  /** Acción del estado vacío: lo que sirve hacer desde aquí. */
  function emptyAction() {
    if (view !== 'inbox' && inboxCount > 0)
      return (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => selectView('inbox')}>
          Ordenar la bandeja ({inboxCount})
        </button>
      )
    if (view === 'archived') return null
    return (
      <button type="button" className="btn btn--primary btn--sm" onClick={() => setSheet({ note: null })}>
        <IconPlus size={18} /> Escribir una nota
      </button>
    )
  }

  return (
    <div className="screen">
      {searching ? (
        <search className="notes-find">
          <label className="notes-find__field">
            <IconSearch size={18} />
            <input
              type="search"
              placeholder="Buscar en todas tus notas"
              aria-label="Buscar en todas tus notas"
              enterKeyHint="search"
              autoFocus
              value={query}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearch(null)
                // "Buscar" del teclado: los resultados ya están, solo lo guarda.
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
          <button type="button" className="btn--link notes-find__cancel" onClick={() => setSearch(null)}>
            Cancelar
          </button>
        </search>
      ) : (
        <>
          <header className="row row--between screen__header">
            <h1 className="screen__title">Notas</h1>
            <div className="notes-tools">
              <button
                type="button"
                className="notes-tools__btn"
                aria-label="Buscar notas"
                onClick={() => setSearch('')}
              >
                <IconSearch size={20} />
              </button>
              <button
                type="button"
                className="notes-tools__btn"
                aria-label="Archivadas"
                aria-pressed={view === 'archived'}
                onClick={() => selectView(view === 'archived' ? 'inbox' : 'archived')}
              >
                <IconArchive size={20} />
              </button>
            </div>
          </header>

          {/* Captura: escribir es lo primero que se hace aquí. */}
          <div className="notes-capture">
            <button
              type="button"
              className="notes-capture__write"
              aria-label="Nueva nota"
              onClick={() => setSheet({ note: null })}
            >
              <IconPlus size={18} />
              <span>Escribe una nota…</span>
            </button>
            <button
              type="button"
              className="notes-capture__list"
              aria-label="Nueva lista"
              onClick={() => setSheet({ note: null, asList: true })}
            >
              <IconChecklist size={20} />
            </button>
          </div>

          <fieldset className="seg notes-seg" aria-label="Vista de notas">
            {TABS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`seg__btn${view === v.id ? ' seg__btn--active' : ''}`}
                aria-pressed={view === v.id}
                onClick={() => selectView(v.id)}
              >
                {v.label}
                {v.id === 'inbox' && inboxCount > 0 && (
                  <span className="notes-seg__count">{inboxCount}</span>
                )}
              </button>
            ))}
          </fieldset>
        </>
      )}

      {loadError && <LoadError message={loadError} onRetry={() => setReload((n) => n + 1)} />}

      {notes === null && !loadError && <SkeletonList rows={3} />}

      {orphan && !searching && <NoteUnsavedText deleted draft={orphan} onRecover={recoverOrphan} onDiscard={discard} />}

      {searching && typed && (
        <>
          <p className="sr-only" role="status">
            {found.active.length + found.archived.length} resultados
          </p>
          {found.active.length > 0 && renderList(found.active)}
          {found.archived.length > 0 && (
            <section className="notes-section notes-section--archived" aria-label="Archivadas">
              <h2 className="section-title">Archivadas</h2>
              {renderList(found.archived)}
            </section>
          )}
          {notes !== null && found.active.length + found.archived.length === 0 && (
            <div className="empty notes-empty">
              <p className="empty__title">Sin resultados</p>
              <p className="muted">Ninguna nota coincide con «{query.trim()}».</p>
            </div>
          )}
        </>
      )}

      {!searching && notes !== null && (
        <>
          {view === 'archived' && <h2 className="section-title notes-archived-title">Archivadas</h2>}
          {shown.length === 0 && (
            <div className="empty notes-empty">
              <span className="empty__icon">
                <IconNote size={32} />
              </span>
              <p className="empty__title">{empty.title}</p>
              <p className="muted">{empty.text}</p>
              {emptyAction()}
            </div>
          )}

          {grouped &&
            groupNotes(shown, goals).map((group) => (
              <section key={group.key} className="notes-section" aria-label={group.label}>
                <div className="section-head notes-group">
                  {group.area && (
                    <span
                      className="notes-group__glyph"
                      style={nicheAccent(group.tone ?? group.area)}
                      aria-hidden="true"
                    >
                      <NicheIcon area={group.area} size={16} />
                    </span>
                  )}
                  <h2 className="section-title notes-group__title">{group.label}</h2>
                  <span className="small muted">{group.notes.length}</span>
                </div>
                {renderList(group.notes, false)}
              </section>
            ))}

          {!grouped && pinned.length > 0 && (
            <section className="notes-section" aria-label="Fijadas">
              <h2 className="section-title">Fijadas</h2>
              {renderList(pinned)}
            </section>
          )}
          {!grouped && others.length > 0 && (
            <section className="notes-section" aria-label="Notas">
              {pinned.length > 0 && <h2 className="section-title">Otras</h2>}
              {renderList(others)}
            </section>
          )}
        </>
      )}

      {sheet && (
        <NoteSheet
          note={sheet.note}
          startAsList={sheet.asList}
          newGoalId={sheet.goalId}
          goals={goals}
          onChange={(note) => {
            if (sheet.note === null && sheetRef.current === sheet) setCreatedId(note.id)
            upsert(note)
          }}
          onRemove={remove}
          onClose={closeSheet}
        />
      )}
    </div>
  )
}
