import { GOTO_WIZARD_KEY } from '@/app/onboardingIntent'
import { adoptNoteDrafts, removeNoteDrafts } from '@/lib/noteDraft'
import { WIZARD_DRAFT_KEY } from '@/lib/wizardDraft'

// Toda clave nueva con datos de la cuenta va aquí; las preferencias del dispositivo no.
export const GOAL_EDIT_DRAFT_PREFIX = 'logralo.goal-edit.'
export const EVENT_EDIT_DRAFT_PREFIX = 'logralo.event-edit.'
export const COACH_NUDGE_PREFIX = 'logralo.coach-nudge.'
export const BACKFILL_KEY = 'logralo.backfill-v1'
export const LEARN_READ_KEY = 'logralo-learn-read'

const OWNER_KEY = 'logralo.data-owner'
/** Datos apartados de otras cuentas: { userId: { clave: valor } }. */
const STASH_KEY = 'logralo.data-stash'

interface Area {
  storage: () => Storage
  keys: string[]
  prefixes: string[]
}

const AREAS: Area[] = [
  {
    storage: () => sessionStorage,
    keys: [WIZARD_DRAFT_KEY, GOTO_WIZARD_KEY, BACKFILL_KEY],
    prefixes: [GOAL_EDIT_DRAFT_PREFIX, EVENT_EDIT_DRAFT_PREFIX, COACH_NUDGE_PREFIX],
  },
  { storage: () => localStorage, keys: [LEARN_READ_KEY], prefixes: [] },
]

type Entries = Record<string, string>

function liveKeys(store: Storage, area: Area): string[] {
  const all = Array.from({ length: store.length }, (_, i) => store.key(i) ?? '')
  return all.filter((k) => area.keys.includes(k) || area.prefixes.some((p) => k.startsWith(p)))
}

function readStash(store: Storage): Record<string, Entries> {
  try {
    const parsed: unknown = JSON.parse(store.getItem(STASH_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Entries>) : {}
  } catch {
    return {}
  }
}

/** Aparta lo del dueño anterior y devuelve a su sitio lo de `userId`. */
function swapOwner(area: Area, userId: string): boolean {
  const store = area.storage()
  const owner = store.getItem(OWNER_KEY)
  if (owner === userId) return false
  const stash = readStash(store)
  const keys = owner ? liveKeys(store, area) : []
  if (owner) stash[owner] = Object.fromEntries(keys.map((k) => [k, store.getItem(k) ?? '']))
  const mine = stash[userId] ?? {}
  delete stash[userId]
  // Primero se quita lo ajeno: si después no hay espacio para apartarlo, se pierde pero no se expone.
  for (const k of keys) store.removeItem(k)
  store.setItem(STASH_KEY, JSON.stringify(stash))
  for (const [k, v] of Object.entries(mine)) store.setItem(k, v)
  store.setItem(OWNER_KEY, userId)
  return owner !== null
}

/** Va antes de entregar la sesión a la app. True si el dispositivo era de otra cuenta. */
export function claimSessionData(userId: string): boolean {
  let changed = false
  for (const area of AREAS) {
    try {
      changed = swapOwner(area, userId) || changed
    } catch {
      /* sin almacenamiento no quedó nada que apartar */
    }
  }
  adoptNoteDrafts(userId)
  return changed
}

/** Borra lo de la cuenta con sesión; lo apartado de otras cuentas se conserva. */
export function clearSessionData(): void {
  let owner: string | null = null
  for (const area of AREAS) {
    try {
      const store = area.storage()
      owner ??= store.getItem(OWNER_KEY)
      for (const k of liveKeys(store, area)) store.removeItem(k)
      store.removeItem(OWNER_KEY)
    } catch {
      /* sin almacenamiento no hay nada que borrar */
    }
  }
  removeNoteDrafts(owner)
}
