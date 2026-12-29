/** Fallo del coach que el handler traduce a `ai_unavailable`. */
export class PlannerError extends Error {
  /** `answered`: algún modelo respondió (y se pagó), aunque la respuesta no sirviera. */
  constructor(
    message: string,
    readonly answered = false,
  ) {
    super(message)
  }
}
