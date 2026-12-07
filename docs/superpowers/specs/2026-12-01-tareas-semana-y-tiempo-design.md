# Tareas de la semana y tareas con tiempo

Fecha: 2026-12-01 · Rama: `feat/tareas-semana-y-tiempo`
Análisis previo: `docs/analisis/2026-12-01-tareas-semana-y-duracion-propuesta.md`
Amplía: `2026-11-07-ia-organizar-dia-design.md`, `2026-11-30-organizar-dia-fiabilidad-design.md`

## 1. Problema

La persona tiene las ideas en el aire: no quiere planear el día, quiere anotar lo que debe salir
en la semana. Hoy no puede:

- Una tarea exige día (`plan_date` obligatorio) y no existe ningún concepto de semana guardado.
- Una tarea solo se tacha: no tiene hora, duración ni tiempo dedicado.
- Las tareas solo se ven en Hoy; la agenda y la vista de semana no las cargan.
- Lo no hecho solo se ofrece al día siguiente; después desaparece.
- La IA de "organizar el día" no recibe tareas y, al crear una, descarta la duración.

## 2. Decisiones del usuario (2026-12-01)

1. La tarea lleva **tiempo estimado** (cuánto cree que tarda).
2. El **cronómetro tipo pomodoro es opcional**: quien no lo quiere nunca lo ve como paso
   obligatorio y sigue tachando la tarea como hoy.
3. Una tarea con hora **sigue siendo tarea**; no se convierte en evento.
4. La tarea puede tener **plazo** (fecha límite), aparte del día en que se piensa hacer.
5. **Arrastrar y soltar** entra completo: de la semana al día, entre días y a una hora.
6. **Estadísticas** de tiempo estimado frente a real.
7. El pomodoro tiene **pantalla propia** y sus tiempos se pueden ajustar.

Regla que distingue las dos entidades: un evento es una cita con hora fija; una tarea es algo por
hacer que se puede mover de hora, de día o de semana.

## 3. Modelo de datos (migración 0023)

Cambios sobre `public.tasks`. RLS ya está activa en la tabla; no se agregan tablas.

| Columna | Tipo | Significado |
|---|---|---|
| `plan_date` | `date`, pasa a opcional | Día de la tarea. Vacío = sin día. |
| `week_start` | `date`, opcional | Lunes de la semana para la que se anotó; cuenta mientras no tiene día. |
| `start_time` | `time`, opcional | Hora de inicio. Solo válida con `plan_date`. |
| `duration_min` | `int`, opcional, 5 a 600 | Tiempo estimado. Mismo rango que el borrador de la IA. |
| `due_date` | `date`, opcional | Plazo: último día para tenerla hecha. |
| `spent_seconds` | `int`, 0 por defecto | Tiempo real acumulado con el cronómetro. |
| `focus_started_at` | `timestamptz`, opcional | Intervalo de cronómetro en curso. Vacío = detenido. |

Reglas:

- La semana de una tarea es la de su día si lo tiene; si no, la anotada en `week_start`. Así
  mover una tarea de día nunca deja dos datos que puedan contradecirse, y las filas existentes no
  necesitan relleno.
- La semana empieza el lunes, igual que `startOfWeek` en `src/lib/date`.
- Restricciones: `plan_date` o `week_start` presentes; `start_time` exige `plan_date`.
- Índice nuevo `(user_id, week_start)` sobre las tareas sin día.
- `due_date` es independiente de `plan_date`: el día dice cuándo la trabajo; el plazo, cuándo
  vence. No hay restricción entre ambos; planearla después del plazo se permite y se avisa.
- `public.profiles` gana `focus_minutes` (25 por defecto, 5 a 120) y `break_minutes` (5 por
  defecto, 1 a 60), junto a `default_session_minutes`, para que el ajuste siga a la persona entre
  dispositivos.
- El índice único `tasks_goal_day_uniq` no estorba: las tareas sin día tienen `plan_date` vacío.
- `src/services/tasks.ts` ya tolera columnas ausentes para `area`; las nuevas siguen ese patrón
  para que la app no falle si la migración aún no corre.

Pendiente del usuario: correr la 0023, y confirmar antes que la 0009 y la 0022 están aplicadas en
producción.

## 4. Dominio

Funciones puras nuevas en `src/domain/weekTasks.ts`, con pruebas:

- `unscheduled(tasks)`: tareas de la semana sin día, pendientes.
- `fitsGap(task, gapMin)`: cabe si no tiene duración o si su duración es menor o igual al hueco.
- `dayLoad(tasks, freeMin)`: minutos estimados de las tareas pendientes del día frente a los
  minutos libres. Las tareas sin duración se cuentan aparte ("y 2 sin tiempo estimado").
- `weekLoad(tasks)`: minutos estimados pendientes de la semana y cuántas siguen sin día.
- `lastWeekLeftovers(tasks, weekStart)`: pendientes de la semana anterior.
- `taskElapsedSeconds(task, now)`: `spent_seconds` más el intervalo en curso.
- `dueState(task, today)`: sin plazo, a tiempo, vence hoy, vencida, o planeada después del plazo.
- `sortForWeek(tasks)`: primero las vencidas y las de plazo más cercano, luego el resto.
- `estimateStats(tasks)`: ver sección 8.

Los minutos libres del día salen de `freeIntervals` (`src/domain/clock.ts`), que ya existe.

## 5. Interfaz

### 5.1 Captura

El campo de una línea de Hoy gana dos controles, ambos opcionales:

- Selector **Hoy / Esta semana**. Recuerda la última elección durante la sesión.
- Chips de tiempo: 15 min, 30 min, 1 h, 2 h, Otro. Sin elegir, la tarea queda sin duración.
- Chip **Plazo**, cerrado por defecto: Hoy, Mañana, Viernes, Otra fecha. Sin elegir, no hay plazo.

Los tres controles van en una sola fila bajo el campo y aparecen al enfocar el campo, para que
quien solo escribe y envía no vea nada nuevo.

El mismo componente de captura se usa en la bandeja de la vista de semana.

### 5.2 Hoy

- Sección plegada **"Esta semana (N)"** bajo lo de hoy, con las tareas sin día. Plegada por
  defecto para respetar la dieta de información.
- Cada fila: título, tiempo estimado si lo tiene, y el botón **"Hoy"** (`moveTaskToDate`).
- La fila de una tarea de hoy muestra hora y duración en lugar del literal "Sin hora" cuando las
  tiene.
- Plazo en la fila: "Vence el viernes", "Vence hoy" o "Venció ayer". Solo "vence hoy" y
  "venció" llevan énfasis.
- Una tarea de la semana sin día cuyo plazo es hoy o ya pasó sube sola a la lista de hoy con la
  marca de plazo; no se queda escondida en la sección plegada.
- Línea de capacidad sobre la lista, solo si hay al menos una tarea con duración: "Tus tareas
  suman 4 h; te quedan 3 h libres". Sin juicio ni color de alarma; es un dato.

### 5.3 Agenda del día

- La agenda carga las tareas del día. `AgendaRowItem` gana el tipo `task`.
- Tarea con hora: entra a su bloque de tiempo con su duración (30 min si no tiene).
- Tarea sin hora: va bajo "Sin hora", junto a lo que ya se muestra ahí.
- Tocar una tarea abre una hoja para editar título, día, hora, duración y área, tacharla, iniciar
  el cronómetro o devolverla a "Esta semana" (quita día y hora).

### 5.4 Al agregar un espacio

Al tocar un hueco libre o el "+" de la agenda:

- Antes del formulario aparece **"De esta semana"**: las tareas sin día que caben en el hueco
  (`fitsGap`), hasta cinco, primero las que tienen duración.
- Elegir una le asigna ese día y la hora de inicio del hueco.
- "Algo nuevo" abre el formulario de siempre.
- Si no hay tareas de la semana, la sección no aparece.

### 5.5 Vista de semana

- Bandeja **"Sin día (N)"** sobre el acordeón, con la carga de la semana ("6 h por ubicar").
- Cada tarea tiene chips de día (L M X J V S D); los días pasados salen deshabilitados.
- La bandeja se ordena con `sortForWeek`. Asignar un día posterior al plazo se permite y la
  fila lo dice ("después del plazo").
- El resumen de cada día cuenta sus tareas.

### 5.6 Cierre de semana

- El primer día de la semana, Hoy muestra **"De la semana pasada (N)"** con "Traer a esta semana"
  (actualiza `week_start`, deja la tarea sin día) y "Descartar" (`postponed`, como hoy).
- La fila actual de pendientes de ayer se mantiene y se amplía a los días anteriores de la semana
  en curso, para que una tarea de hace dos días no se pierda.
- Nunca hay arrastre silencioso.

### 5.7 Arrastrar y soltar

Complementa los botones y chips; nunca los reemplaza (teclado y lectores de pantalla usan esos).

- Se arrastra por un asa en la fila, con eventos de puntero y movimiento por `transform`, igual
  que `src/screens/notes/useItemDrag.ts`. Sin librería nueva. El asa evita el choque con el
  desplazamiento vertical en móvil.
- Hook nuevo `useTaskDrag` con zonas de destino declaradas (`data-drop`), distinto del de notas,
  que solo reordena dentro de una lista.
- Movimientos:
  - Hoy: de "Esta semana" a la lista de hoy, y de hoy de vuelta a "Esta semana".
  - Vista de semana: de la bandeja "Sin día" a un día, de un día a otro, y de un día a la
    bandeja. El día de destino se abre al pasar por encima.
  - Agenda del día: de "Sin hora" a un hueco o bloque (toma esa hora, redondeada a 15 min), de
    una hora a otra, y de una hora a "Sin hora".
- Al acercar la fila al borde, la pantalla se desplaza sola.
- La zona de destino se resalta; soltar fuera de una zona devuelve la fila a su lugar.
- Cada movimiento muestra "Deshacer", con el mismo patrón que ya usa Notas.
- Con `prefers-reduced-motion` el movimiento es directo, sin animación de acomodo.

## 6. Pomodoro opcional

- Se entra desde la hoja de la tarea con la acción secundaria **"Enfocarme"**. No aparece en la
  captura ni en la fila, y tachar la tarea nunca pasa por él.
- Pantalla propia en `/tarea/:taskId/enfoque`, con el anillo (`SessionRing`), el título de la
  tarea, el ciclo en curso y los controles pausar, terminar ciclo y marcar hecha. Sigue el patrón
  de `SessionRun`.
- Ciclos de enfoque y pausa con los tiempos del perfil (25 y 5 por defecto). Se ajustan desde la
  misma pantalla y desde Perfil: enfoque 15, 25, 45, 50 u otro; pausa 5, 10, 15 u otro.
- La pantalla cuenta los ciclos completados en esa sentada.
- Persistencia: al iniciar se guarda `focus_started_at`; al pausar, terminar un ciclo o tachar, el
  intervalo se suma a `spent_seconds` y `focus_started_at` se vacía. Sobrevive a recargas.
- La pausa es solo de pantalla y no se guarda; si la app se recarga durante la pausa, el
  cronómetro queda detenido.
- Un solo cronómetro a la vez: si hay una sesión de meta u otra tarea corriendo, iniciar pide
  pausar la anterior.
- Si la tarea tiene duración estimada, la hoja muestra "Llevas 40 min de 1 h". No se compara ni se
  juzga al terminar.
- Un `focus_started_at` con más de 4 horas se cierra contando solo un ciclo, para no inflar el
  tiempo por un cronómetro olvidado.

## 7. IA

Se mantiene el principio vigente: la IA entiende y propone, el código ubica, la persona acepta, y
todo cambio es reversible.

### 7.1 Organizar el día

- **Contexto nuevo:** las tareas del día (ref `task:<id>`, con hora y duración) y hasta 30 tareas
  de la semana sin día en un bloque aparte `<semana>` (id, título, duración, área).
- **Traer de la semana:** la IA devuelve en `items` el ref de una tarea de `<semana>`. El parser
  solo acepta ids que recibió. El código la ubica como cualquier flexible.
- **Operación nueva** `scheduleTask` (día y hora de una tarea existente, con sus valores previos
  para deshacer), en `dayPlan.ts`, `dayOps.ts` y los ejecutores de `Calendar.tsx`.
- **Duración guardada:** `createTask` lleva `durationMin` y, si el ítem quedó con hora, `start`.
- **Plazo:** cada tarea llega a la IA con su plazo. Una tarea que vence hoy se propone primero y
  se ubica con el mecanismo `before`/`early` que ya existe. Una tarea nueva puede traer plazo
  ("para el viernes") en un campo `due`.
- **Capacidad:** el código entrega los minutos libres del día. La regla "no opines si alcanza" se
  cambia por: puede elegir qué traer, solo puede citar la cifra de tiempo libre que recibió, y no
  recorta duraciones que dio la persona.
- **Modo "Aplicar solo":** traer una tarea de la semana cuenta como mover algo existente y exige
  revisión.

### 7.2 Captura de tareas de la semana

"Esta semana tengo que entregar el informe, llamar al banco y revisar la moto" crea tareas sin
día. Cada ítem nuevo puede venir con `scope: "week"`; el código lo guarda con `week_start` y sin
`plan_date`. La duración sigue las reglas actuales: la que diga la persona, un supuesto declarado
en `assumptions`, o ninguna.

### 7.3 Repartir la semana (fase 5)

Acción nueva `week`: recibe las tareas sin día y, por cada día restante, los minutos libres y los
títulos de lo ya ubicado. Devuelve una propuesta `tarea → día`; las horas no las decide. El código rechaza un día posterior
al plazo de la tarea y, si no hay día que quepa antes del plazo, lo dice en vez de forzarlo. La
persona revisa y acepta por día. Cuenta como un uso de la cuota diaria.

## 8. Estadísticas de tiempo

Sección nueva **"Tiempo en tareas"** en Progreso (`src/screens/Progress.tsx`), calculada por
`estimateStats` sobre las tareas hechas.

- **Estimado frente a real:** de las tareas hechas con duración estimada y tiempo de pomodoro,
  cuánto se estimó y cuánto tomaron, por semana, en las últimas 8 semanas.
- **Qué tan bien estimo:** una frase con la tendencia ("Tus tareas suelen tomar un 20 % más de lo
  que estimas"). Se muestra a partir de 5 tareas con ambos datos; antes, un estado vacío que
  explica qué falta.
- **Por área:** tiempo real por área de vida, con los colores de área existentes.
- **Semana:** tareas hechas frente a anotadas, y cuántas se cumplieron dentro del plazo.
- Solo entran al cálculo de estimación las tareas con los dos datos; las que se tacharon sin
  pomodoro cuentan para "hechas" y "dentro del plazo", no para la comparación de tiempo.
- La tendencia de estimación se ofrece también al capturar: si la persona suele quedarse corta,
  el chip de tiempo lo dice una vez ("sueles tardar un poco más"), sin cambiar el valor.
- Los gráficos siguen la skill `dataviz` y los estilos de Progreso.

## 9. Fuera de alcance

- Tareas recurrentes (para eso están los hábitos).
- Limpiar los valores `goal` y `suggested` de `tasks.source` (DDL aparte, decisión del usuario).

## 10. Deuda dentro del alcance

- Tareas invisibles en la agenda y en la semana (5.3, 5.5).
- Pendientes de días anteriores que solo se ofrecen un día (5.6).
- Duración descartada por la IA al crear una tarea (7.1).
- `src/components/TaskItem.tsx` sin uso: se reutiliza para la fila de tarea o se elimina.
- `src/services/tasks.ts` sin pruebas propias: se agregan.

## 11. Fases

Cada fase queda usable sola y termina con typecheck, lint, pruebas y verificación en navegador
(móvil y escritorio).

1. **Semana, tiempo y plazo a mano:** migración 0023, dominio, captura (5.1), Hoy (5.2), tareas
   en la agenda (5.3), bandeja de semana (5.5), cierre de semana (5.6).
2. **Conexión con los espacios:** sugerencias al agregar un espacio (5.4) y arrastrar y soltar
   (5.7).
3. **Pomodoro y estadísticas:** pantalla de enfoque y ajustes (6), "Tiempo en tareas" (8).
4. **IA en el día:** 7.1 y 7.2, con sus pruebas de parser y la sonda `probe:day`.
5. **IA en la semana:** 7.3.
