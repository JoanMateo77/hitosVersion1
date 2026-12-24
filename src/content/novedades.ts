import type { Novedad } from '@/domain/novedades'

/**
 * Qué subimos. Antes de cada despliegue agrega una entrada AL PRINCIPIO con la
 * fecha como `id`: si el `id` no cambia, el aviso no vuelve a salir. Una frase
 * por punto, en el lenguaje del usuario (qué puede hacer ahora, no qué archivo
 * tocamos). Máximo cuatro puntos: lo demás no se lee.
 */
export const NOVEDADES: Novedad[] = [
  {
    id: '2026-12-25',
    titulo: 'Hoy separa lo que se quedó atrás',
    items: [
      'Lo que ya pasó de su hora sale en "Pendiente de antes" y "Más tarde hoy" muestra solo lo que falta.',
      'En la Agenda del computador, las tareas sin día de la semana se leen completas y se reparten con un toque.',
      'Si tus hábitos no cargan por la conexión, la app te avisa y te deja reintentar.',
    ],
  },
  {
    id: '2026-12-24',
    titulo: 'Notas a pantalla completa y nada que perder',
    items: [
      'Notas se abre a pantalla completa, busca en todas a la vez y se fija o archiva deslizando la fila.',
      'Si borras una tarea, un evento, una sesión o una etapa por error, toca "Deshacer".',
      'Sin conexión, la app avisa, conserva lo que escribiste y te deja reintentar.',
      'En una sesión puedes volver al reloj tras tocar "Terminé", y la pantalla no se apaga mientras corre.',
    ],
  },
  {
    id: '2026-12-23',
    titulo: 'Tareas de la semana, también desde la Agenda',
    items: [
      'Anota lo que debe salir esta semana sin decidir el día: desde Hoy o con "Agregar" en la Agenda.',
      'Escribe "Llamar al banco 30 min viernes" y la app reconoce el tiempo y el plazo.',
      'Si falla la conexión al guardar una tarea, tu texto sigue ahí para reintentar.',
    ],
  },
  {
    id: '2026-11-07',
    titulo: 'Organiza tu día con IA',
    items: [
      'Cuéntale a la app tu día con tus palabras y te arma un borrador ordenado.',
      'Te pregunta lo que falta (duraciones, choques de horario) y te avisa qué puedes hacer a la vez.',
      'Nada se guarda sin tu sí, y puedes deshacerlo. Entra desde Hoy o con el botón ✦ de la Agenda.',
    ],
  },
  {
    id: '2026-10-28',
    titulo: 'Metas más flexibles y una pestaña de Notas',
    items: [
      'Puedes tener metas sin agenda, solo para tenerlas presentes, y verlas arriba en Hoy.',
      'Desde la Agenda editas los días y la duración, saltas un día sin romper la racha o sacas una meta de la agenda. También puedes eliminar una meta.',
      'Nueva pestaña Notas: bandeja, fijadas y convertir una nota en meta, etapa o tarea. Crecer sigue en Perfil.',
      'Activa en Perfil un recordatorio diario con tus metas.',
    ],
  },
  {
    id: '2026-09-15',
    titulo: 'Agenda por bloques y una app más limpia',
    items: [
      'La agenda agrupa lo que coincide en la misma hora: toca un bloque para desplegarlo.',
      'Cada hábito ocupa una sola fila y el check marca la siguiente repetición.',
      'Menos texto en todas las pantallas: lo secundario se pliega con "Ver más".',
    ],
  },
]
