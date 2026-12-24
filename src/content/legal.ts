import { LEGAL_OWNER } from './legalOwner'

// Este texto describe lo que hace el código: si cambian los datos guardados, los
// proveedores de IA o el borrado de cuenta, hay que actualizarlo en el mismo cambio.

export interface LegalSection {
  title: string
  paragraphs?: string[]
  items?: string[]
}

export interface LegalDocument {
  path: string
  title: string
  intro: string
  sections: LegalSection[]
}

const { name, idNumber, address, contactEmail, jurisdiction, minimumAge } = LEGAL_OWNER

export const PRIVACY: LegalDocument = {
  path: '/privacidad',
  title: 'Política de privacidad',
  intro: 'Qué datos guarda Lógralo, a quién se envían y cómo borrarlos.',
  sections: [
    {
      title: 'Responsable',
      paragraphs: [`${name}, ${idNumber}, ${address}. Contacto: ${contactEmail}.`],
    },
    {
      title: 'Qué datos guardamos',
      items: [
        'Cuenta: tu correo y tu contraseña, que gestiona el servicio de autenticación de Supabase. Si entras con Google, Supabase recibe de Google los datos básicos de tu perfil, como tu correo y tu nombre.',
        'Lo que escribes: metas y sus motivos, etapas, horarios, sesiones y avances, hábitos, tareas, eventos de la agenda, notas y conversaciones con el coach.',
        'Preferencias y uso: tu momento preferido, duración de las sesiones, tiempos de enfoque, hora del recordatorio diario, zona horaria, lecciones leídas y cuántas veces usas la IA cada día.',
        'Fotos que subas: la de perfil y las portadas de tus metas. Antes de subirlas, la app las vuelve a generar en tu dispositivo, lo que elimina metadatos como la ubicación. La foto de perfil queda en una dirección pública: quien tenga el enlace puede verla. Las portadas son privadas.',
        'Recordatorios: si los activas, la dirección y las claves que tu navegador genera para enviarte notificaciones.',
      ],
    },
    {
      title: 'Para qué los usamos',
      paragraphs: [
        'Para que la app funcione: mostrarte tu plan, calcular tu progreso y tus rachas, enviarte los recordatorios que pidas y limitar el uso diario de la IA. El código de la app no incluye herramientas de publicidad ni de analítica.',
      ],
    },
    {
      title: 'Inteligencia artificial',
      paragraphs: [
        'Las funciones con IA envían datos a proveedores externos a través de nuestro servidor: Google (Gemini), Groq u OpenRouter, que a su vez reenvía el pedido a otros proveedores de modelos. Si uno falla, el mismo pedido puede enviarse al siguiente.',
      ],
      items: [
        'Al crear una meta puede enviarse su título para sugerir de qué tipo es.',
        'Con el coach y las sugerencias: la meta, su tipo y área, tu motivo, la fecha, el tiempo semanal, tus respuestas, las etapas, el criterio de éxito, el avance de la semana, la conversación y un resumen de tu historial (porcentaje de sesiones cumplidas, número de metas activas, horas semanales y momento preferido).',
        'Al organizar tu día o tu semana: lo que escribes, la fecha y la hora, los títulos y horarios de lo que hay en tu agenda, tus tareas y los nombres de tus metas activas.',
        'La app no envía a la IA tu correo, tu contraseña, tus fotos ni tus Notas.',
        'Cada proveedor trata lo que recibe según sus propias condiciones. No escribas en estos campos información sensible, como datos de salud, financieros o de otras personas.',
      ],
    },
    {
      title: 'Otros proveedores',
      items: [
        'Supabase: base de datos, autenticación, fotos y envío de recordatorios.',
        'Vercel: aloja la app y el servidor que habla con la IA.',
        'Google Fonts: tu navegador descarga la tipografía desde Google, que recibe datos técnicos como tu dirección IP.',
        'Google: solo si eliges entrar con tu cuenta de Google.',
        'El servicio de notificaciones de tu navegador o sistema: entrega los recordatorios, que pueden incluir nombres de tus metas.',
      ],
    },
    {
      title: 'Lo que queda en tu dispositivo',
      paragraphs: [
        'La app usa el almacenamiento local del navegador para mantener tu sesión iniciada y recordar el tema, las ayudas que ya viste, las lecturas y otras preferencias. También guarda los borradores que no has terminado, incluidas las notas que no se pudieron guardar, mientras siga abierta la pestaña. Si la instalas, se guardan en el dispositivo sus archivos para que abra más rápido; tus datos no se guardan en esa caché. Puedes borrar todo desde los ajustes del navegador.',
        'Al cerrar sesión o eliminar tu cuenta, la app borra de ese dispositivo el registro local de lecturas y los borradores de la pestaña en la que lo haces; preferencias como el tema o las ayudas que ya viste se quedan. Los borradores de otras pestañas abiertas no se borran: quedan apartados, sin mostrarse a otra cuenta, hasta que cierres esas pestañas. Si tu sesión caduca, o entra otra cuenta sin que hayas cerrado la tuya, tus borradores y lecturas quedan apartados en el dispositivo, sin mostrarse a la otra cuenta, y vuelven cuando entras de nuevo (los borradores, solo si no cerraste la pestaña).',
      ],
    },
    {
      title: 'Notificaciones',
      paragraphs: [
        'Solo se activan si las pides en Perfil y das permiso en el navegador. Puedes apagarlas allí mismo cuando quieras; al hacerlo se elimina el registro de ese dispositivo. La app también las apaga en ese navegador al cerrar sesión, al eliminar la cuenta o si entra otra cuenta sin que la anterior haya cerrado la suya. Si no logra avisar al servidor (por ejemplo, sin conexión o porque ya entró otra cuenta), el registro puede quedar guardado aunque ese navegador ya no reciba avisos.',
      ],
    },
    {
      title: 'Borrar tu cuenta',
      paragraphs: [
        'En Perfil, «Eliminar mi cuenta» borra de forma definitiva tu cuenta y los registros asociados en la base de datos: metas, sesiones, hábitos, tareas, agenda, notas, conversaciones y suscripciones de recordatorios.',
        'También borra las fotos que subiste (perfil y portadas). Se borran primero: si alguna no se puede borrar, la cuenta no se elimina y puedes intentarlo de nuevo. Si las fotos se borran pero falla la eliminación de la cuenta, la cuenta sigue activa sin esas fotos. La foto de perfil puede seguir visible en cachés hasta por una hora.',
      ],
    },
    {
      title: 'Tus derechos',
      paragraphs: [
        `Puedes pedir conocer, corregir, actualizar o eliminar tus datos, y retirar tu autorización, escribiendo a ${contactEmail}.`,
      ],
    },
    {
      title: 'Cambios a esta política',
      paragraphs: ['Si cambia, publicaremos aquí la versión nueva con su fecha.'],
    },
  ],
}

export const TERMS: LegalDocument = {
  path: '/terminos',
  title: 'Términos de uso',
  intro: 'Las condiciones para usar Lógralo.',
  sections: [
    {
      title: 'Quién ofrece el servicio',
      paragraphs: [
        `Lógralo es ofrecida por ${name}, ${idNumber}, ${address}. Contacto: ${contactEmail}. Al crear una cuenta o usar la app aceptas estos términos.`,
      ],
    },
    {
      title: 'El servicio',
      paragraphs: [
        'Lógralo te ayuda a planear metas, hábitos, tareas y tu agenda. Puede cambiar, tener fallos o dejar de estar disponible; guarda por tu cuenta lo que no puedas perder.',
      ],
    },
    {
      title: 'Tu cuenta',
      paragraphs: [
        `Debes tener al menos ${minimumAge}. Cuida tu contraseña y avísanos si crees que alguien entró en tu cuenta. Puedes eliminarla cuando quieras desde Perfil.`,
      ],
    },
    {
      title: 'Uso permitido',
      items: [
        'No uses la app para actividades ilegales ni para guardar contenido que vulnere derechos de otras personas.',
        'No intentes entrar en cuentas ajenas, saltarte los límites de uso ni afectar el funcionamiento del servicio.',
      ],
    },
    {
      title: 'Tu contenido',
      paragraphs: [
        'Lo que escribes y subes sigue siendo tuyo. Nos autorizas a guardarlo y procesarlo solo para prestarte el servicio, como explica la política de privacidad.',
      ],
    },
    {
      title: 'Sugerencias de la IA',
      paragraphs: [
        'Las respuestas de la IA pueden ser incorrectas o incompletas. Son sugerencias, no asesoría médica, financiera, legal ni profesional: tú decides qué aplicar. El uso diario tiene un límite.',
      ],
    },
    {
      title: 'Responsabilidad',
      paragraphs: [
        'La app se ofrece tal como está. En la medida en que la ley lo permita, no respondemos por los resultados de tus metas ni por pérdidas derivadas del uso o la falta del servicio.',
      ],
    },
    {
      title: 'Ley aplicable y cambios',
      paragraphs: [
        `Aplica: ${jurisdiction}. Si estos términos cambian, publicaremos aquí la versión nueva con su fecha.`,
      ],
    },
  ],
}
