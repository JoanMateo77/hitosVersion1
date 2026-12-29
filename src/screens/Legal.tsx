import type { MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconChevronLeft } from '@/components/icons'
import { LEGAL_OWNER } from '@/content/legalOwner'
import type { LegalDocument } from '@/content/legal'
import { useScrollToTop } from '@/hooks/useScrollToTop'

export function Legal({ doc }: Readonly<{ doc: LegalDocument }>) {
  const navigate = useNavigate()
  useScrollToTop()

  function goBack(e: MouseEvent) {
    // idx = posición en el historial de la app; 0 es entrada directa por el enlace.
    if (!((window.history.state as { idx?: number } | null)?.idx ?? 0)) return
    e.preventDefault()
    void navigate(-1)
  }

  return (
    <main className="screen screen--full flow-screen legal">
      <Link className="back-link legal__back" to="/" onClick={goBack}>
        <IconChevronLeft size={18} /> Volver
      </Link>
      <header className="screen__header">
        <h1 className="screen__title">{doc.title}</h1>
        <p className="muted">{doc.intro}</p>
        <p className="faint tiny">Vigente desde: {LEGAL_OWNER.effectiveDate}</p>
      </header>
      <div className="stack stack--lg">
        {doc.sections.map((section) => (
          <section key={section.title} className="card stack stack--sm">
            <h2 className="section-title">{section.title}</h2>
            {section.paragraphs?.map((text) => <p key={text}>{text}</p>)}
            {section.items && (
              <ul className="legal__list">
                {section.items.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </main>
  )
}
