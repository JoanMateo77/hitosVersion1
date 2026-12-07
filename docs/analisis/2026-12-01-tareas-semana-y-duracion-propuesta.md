# Tareas de la semana, tareas con tiempo y su manejo por la IA — propuesta

Fecha: 2026-12-01. Estado: aprobada; el diseño está en
`docs/superpowers/specs/2026-12-01-tareas-semana-y-tiempo-design.md`. No hay nada construido.

Decisiones del usuario: la tarea lleva tiempo estimado; el cronómetro tipo pomodoro es opcional;
una tarea con hora sigue siendo tarea.

Pedido: (1) anotar tareas que deben salir en la semana sin decidir el día, (2) que se conecten de
forma natural con el momento de armar el día o agregar un espacio, (3) que una tarea pueda tener
tiempo y no solo tacharse, (4) que la IA maneje todo lo anterior.

## 1. Diagnóstico

Comprobado en el código, salvo donde se indica.

1. **Una tarea no puede existir sin día.** `plan_date` es obligatorio (`supabase/schema.sql:52`) y
   no hay ninguna columna de semana en ninguna tabla; la semana es solo una vista calculada.
2. **La tarea es la entidad más pobre.** Tiene título, día, estado y área (`src/lib/types.ts:91`).
   No tiene hora ni duración. Las sesiones de meta y los eventos sí tienen tiempo.
3. **La tarea solo vive en Hoy.** La agenda no la carga: su tipo de fila solo admite sesión, hábito
   y evento (`src/screens/calendar/agendaItems.ts:38`) y la única lectura de tareas del proyecto
   está en `src/screens/Today.tsx:206`. Una tarea creada para otro día, o por la IA, no se ve en la
   agenda ni en la semana.
4. **Capturar una tarea es una línea de texto para hoy** (`src/screens/today/TodayLater.tsx:207`).
   No hay bandeja, ni "sin programar", ni lista de varios días.
5. **Lo no hecho se pierde al segundo día.** Hoy solo trae las tareas de ayer
   (`src/screens/Today.tsx:212`); una tarea de hace dos días desaparece de la vista.
6. **La IA no ve las tareas y descarta el tiempo.** Su contexto son sesiones, eventos y hábitos con
   hora (`src/screens/calendar/dayPlannerItems.ts:27`). Maneja duración en el borrador, pero al
   guardar una tarea solo conserva título y área (`src/domain/dayPlan.ts:503`). Trabaja sobre un
   único día y tiene prohibido opinar si el tiempo alcanza (`src/domain/dayPlanAi.ts:169`).

Ningún spec ni auditoría del repo menciona o descarta tareas semanales o duración de tarea (según
el agente de reconocimiento; no revisé cada documento).

## 2. Propuesta por piezas

### 2.1 Una tarea puede ser "de la semana" (dolor 1)

- La tarea gana `week_start` (lunes de su semana) y `plan_date` pasa a ser opcional. Una tarea
  tiene día, o semana, o ambos.
- Cuando se le asigna día conserva su semana. Así la lista semanal muestra todo lo de la semana:
  lo que sigue sin día y lo que ya quedó en un día, con su avance.
- Captura: el mismo campo de una línea, con un selector "Hoy / Esta semana". Sin formulario nuevo.
- Origen: patrón comprobado en la documentación de Sunsama (tarea de la semana sin día, con aviso y
  botón para elegir día) y de Things (activas sin fecha separadas de las que no tienen plan).

### 2.2 La conexión con el día (dolor 2)

Cuatro puntos de contacto, todos de un toque:

- **En Hoy:** una sección plegada "Esta semana (N)" bajo lo de hoy. Cada tarea tiene el botón
  "Hoy", que reutiliza `moveTaskToDate`.
- **Al agregar un espacio:** al tocar un hueco libre o el "+" de la agenda, antes del formulario en
  blanco aparecen las tareas de la semana que caben en ese hueco según su duración. Elegir una la
  coloca ahí. Es la pieza que hace natural la conexión: la lista viene a ti cuando abres un espacio.
- **En la vista de semana:** una bandeja "Sin día" sobre el acordeón, con chips de día (L M X J V
  S D) para asignar. Sin arrastre, que en móvil es frágil.
- **Las tareas se ven en la agenda:** entran al día bajo "Sin hora" y, si tienen hora, en su bloque.
  Cierra la brecha del punto 3 del diagnóstico.

### 2.3 Tarea con tiempo (dolor 3)

- `duration_min` opcional, con chips al capturar (15 min, 30 min, 1 h, 2 h, otro). Si no se elige,
  la tarea queda como hoy: solo se tacha.
- `start_time` opcional: una tarea con hora ocupa su bloque en la agenda y sigue siendo tarea
  (conserva su semana y su casilla).
- La duración se usa para tres cosas: filtrar qué cabe en un hueco, mostrar la capacidad del día
  ("te quedan 3 h libres; tus tareas suman 4 h") y la carga pendiente de la semana.
- La capacidad la calcula el código con los huecos que ya existen (`freeGapsMinutes`), no la IA.
- Origen: en las herramientas revisadas la duración es opcional y solo se exige cuando algo depende
  de ella. Sunsama muestra cuánto tiempo planeado queda en la semana y si cabe (documentación
  oficial).

### 2.4 Cierre de semana (hallazgo)

- El lunes aparece una fila "De la semana pasada (N)" con "Traer a esta semana" o "Descartar",
  igual que hoy se hace con las tareas de ayer. Nunca arrastre silencioso.
- Sin esto la lista semanal se vuelve un cementerio. Dato de apoyo, correlacional: en un estudio
  observacional de una app de tareas, las tareas sin hora se abandonaron el doble que las que
  tenían hora (61,8 % frente a 31,5 %; https://arxiv.org/pdf/2609.15904, cifra tomada del resumen
  de búsqueda, sin abrir el artículo).

### 2.5 La IA (dolor 4)

Se mantiene el principio vigente: la IA entiende y propone; el código coloca; la persona acepta.

- **Lee:** "organizar el día" recibe las tareas del día y las de la semana sin día, con su duración.
- **Trae:** puede proponer cuáles traer a hoy. Operación nueva y reversible: asignar día y hora a
  una tarea existente. Solo acepta identificadores de tareas que recibió.
- **Captura:** "esta semana tengo que entregar el informe, llamar al banco y revisar la moto" crea
  tareas de la semana sin día, con la duración que la persona diga o un supuesto declarado.
- **Guarda el tiempo:** la duración que hoy se descarta al crear la tarea queda persistida.
- **Capacidad:** la regla "no opines si alcanza" se ajusta: la IA puede elegir qué traer, pero la
  cifra de tiempo libre se la entrega el código y es la única que puede citar.
- **Reparto semanal (fase aparte):** una acción nueva que propone qué tarea va en qué día; las
  horas dentro de cada día las sigue ubicando el código.

## 3. Descartado

- **Convertir la tarea en evento al darle hora:** pierde el vínculo con la semana y duplica datos.
- **Lista semanal como una nota con casillas:** ya existe en Notas, pero no tiene fecha ni tiempo y
  la IA no la puede ubicar en el día.
- **Auto-agendado continuo:** las reseñas de Motion repiten que reordena el día sin avisar (fuente
  de terceros, con posible sesgo). Contradice además la regla del producto de que la IA propone.
- **Objetivos semanales como contenedor obligatorio (Sunsama):** exige crear el objetivo antes que
  la tarea; choca con "tengo las ideas en el aire".
- **Duración obligatoria:** frena la captura rápida.

## 4. Fases

Cada una se puede usar sola.

1. **Semana y tiempo a mano.** Migración; captura "Hoy / Esta semana" con duración; sección "Esta
   semana" en Hoy; bandeja "Sin día" en la vista de semana; tareas visibles en la agenda; cierre
   de semana.
2. **Conexión con los espacios.** Sugerencias al tocar un hueco o el "+"; tarea con hora dentro de
   su bloque; capacidad del día y carga de la semana.
3. **IA en el día.** Lee tareas, trae de la semana, captura tareas semanales, guarda la duración.
4. **IA en la semana.** Reparto de las tareas sin día entre los días que quedan.

## 5. Deuda que se paga en el camino

- Las tareas no aparecen en la agenda ni en la semana (fase 1).
- El arrastre solo mira un día atrás (fase 1, con el cierre de semana).
- La IA descarta la duración al crear una tarea (fase 3).
- `src/components/TaskItem.tsx` no lo importa nadie; se elimina o se reutiliza (fase 1).
- `src/services/tasks.ts` no tiene pruebas propias; se agregan al tocarlo (fase 1).

Pendiente de decisión del usuario:

- **Migración 0023** (la última es la 0022): `plan_date` opcional, `week_start`, `duration_min`,
  `start_time` y la condición "día o semana". Conviene una sola migración para las cuatro fases.
- Los valores `goal` y `suggested` de `tasks.source` ya no se generan (según el spec de base
  sólida, reportado por el agente). Limpiarlos también es DDL.
- La auditoría de noviembre indica que las migraciones 0009 y 0022 podían seguir sin aplicarse en
  producción (no verificado). Hay que confirmarlo antes de la 0023.

## 6. Riesgos y costos

- **Solape tarea/evento:** con hora y duración, la tarea se parece al evento. Regla propuesta:
  evento es una cita con hora fija; tarea es algo por hacer que se puede mover. Hay que sostenerla
  en la interfaz.
- **Subestimación:** una revisión de estudios reporta subestimaciones de duración con mediana
  cercana al 15 % (https://pages.ucsd.edu/~mckenzie/Royetal2005PsychBull.pdf, cifra del resumen de
  búsqueda). No se propone inflar las duraciones; sí mostrar la capacidad para que el exceso se vea.
- **Cuota de IA:** cada acción cuenta un uso de los 100 diarios (`src/server/planMeta.ts:23`). El
  reparto semanal envía el contexto de varios días; hay que acotarlo a los topes actuales.
- **Sin evidencia:** no se encontró un estudio que compare planear por semana flexible contra día
  fijo. La apuesta se apoya en el pedido del usuario y en el patrón de las herramientas.
- No se verificó en documentación oficial: que la duración de Todoist exija hora, el arrastre de
  Sunsama del backlog al día, ni el detalle de Akiflow y Reclaim.
