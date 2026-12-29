/**
 * Datos del responsable que muestran /privacidad y /terminos. Es el único sitio
 * donde se completan: cambia cada marcador [COMPLETAR] antes de publicar.
 */
export const LEGAL_OWNER = {
  name: '[COMPLETAR: nombre o razón social del responsable]',
  idNumber: '[COMPLETAR: documento o NIT]',
  address: '[COMPLETAR: ciudad, país y dirección de notificaciones]',
  contactEmail: '[COMPLETAR: correo de contacto para privacidad]',
  jurisdiction: '[COMPLETAR: ley aplicable y jueces competentes]',
  minimumAge: '[COMPLETAR: edad mínima para usar la app]',
  effectiveDate: '[COMPLETAR: fecha de entrada en vigor]',
}

/** Con algún dato por completar, las páginas legales y sus enlaces no se muestran. */
export const LEGAL_READY = !Object.values(LEGAL_OWNER).some((v) => v.includes('[COMPLETAR'))
