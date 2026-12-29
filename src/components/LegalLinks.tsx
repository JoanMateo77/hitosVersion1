import { Link } from 'react-router-dom'
import { PRIVACY, TERMS } from '@/content/legal'
import { LEGAL_READY } from '@/content/legalOwner'

/** Enlaces a privacidad y términos. `newTab` evita perder un formulario a medio llenar. */
export function LegalLinks({ newTab = false }: Readonly<{ newTab?: boolean }>) {
  if (!LEGAL_READY) return null
  const target = newTab ? '_blank' : undefined
  return (
    <nav className="legal-links" aria-label="Información legal">
      {[PRIVACY, TERMS].map((doc) => (
        <Link key={doc.path} to={doc.path} target={target} rel={newTab ? 'noopener' : undefined}>
          {doc.title}
        </Link>
      ))}
    </nav>
  )
}
