import { useEffect, useState } from 'react'
import { coverUrl, forgetCoverUrl } from '@/services/goalCovers'

/**
 * URL firmada de una portada (null mientras carga, si falla o si no hay foto) y
 * el aviso de que la imagen no cargó: la superficie vuelve a quedar sin foto.
 */
export function useCoverUrl(path: string | null): [url: string | null, markBroken: () => void] {
  const [resolved, setResolved] = useState<{ path: string; url: string } | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    let alive = true
    coverUrl(path)
      .then((url) => {
        if (alive) setResolved({ path, url })
      })
      .catch(() => {
        // Sin foto la superficie conserva el color de la meta: nada que avisar.
      })
    return () => {
      alive = false
    }
  }, [path])
  const url = resolved?.path === path && resolved.url !== broken ? resolved.url : null

  function markBroken() {
    if (!path || !url) return
    // La próxima vez se firma de nuevo en lugar de repetir la que falló.
    forgetCoverUrl(path)
    setBroken(url)
  }

  return [url, markBroken]
}
