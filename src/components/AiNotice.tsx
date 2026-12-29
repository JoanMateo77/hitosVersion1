import { Hint } from '@/components/Hint'

/** A quién llega lo que se escribe para la IA. Va junto a cada campo que se le envía. */
export function AiNotice() {
  return (
    <Hint id="ia-proveedores-2026-12">
      Lo que escribes aquí se envía a servicios de IA externos (Google, Groq u OpenRouter). No incluyas datos sensibles.
    </Hint>
  )
}
