# Organizar el día: que la IA haga lo que dice

Fecha: 2026-11-30 · Rama: `fix/organizar-dia-fiabilidad`
Amplía: `2026-11-07-ia-organizar-dia-design.md`, `2026-11-09-organizar-dia-razonar-y-limite-design.md`

## 1. Problema

Conversación real del 2026-11-30:

1. La persona pide "de 12 pm a 2 pm almuerzo y descanso". La IA responde "aparté el tiempo de
   12:00 pm a 2:00 pm" y el borrador queda igual, con tres tareas dentro de esa franja.
2. Pide "el crédito académico debe ser más temprano porque debo enviarlo". La IA responde "te
   propongo adelantar el crédito" y la tarea sigue de última, a las 5:10 pm.
3. Pregunta "¿dónde queda el gym?" y la IA no da la hora.

Causas, verificadas en el código y reproducidas contra los modelos:

- Nada compara lo que la IA dice con lo que cambió en el borrador.
- El modelo reutiliza refs: una actividad nueva con el ref de otra del borrador la sobrescribe
  (se pierde la tarea original).
- No existe forma de pedir orden: los flexibles se ubican del más largo al más corto.
- La IA no recibe el horario calculado; de un flexible solo ve "sin hora definida".
- Dos actividades `routine` pueden ir a la vez, así que un almuerzo `routine` no bloquea su franja.

## 2. Decisiones

### 2.1 Guardia "dice ↔ hace" (servidor)

La respuesta trae `wantsChange` (obligatorio): true si en ese mensaje la persona pide agregar,
mover, quitar o cambiar algo. `changesDay(ctx, reply)` dice si el turno cambia actividades,
límites del día o trae preguntas.

Con `wantsChange` y sin cambio, el servidor pide **una** corrección (mismo prompt más
`DAY_REPAIR_NOTE`, con el tope de tiempo de las correcciones). Si tampoco cambia nada, la
respuesta se reemplaza por `DAY_NO_CHANGE_REPLY` y se descartan los supuestos de ese turno. Cada
caso deja una línea de log sin texto de la persona (`[day] turno sin efecto: corregido | sin
corregir`).

Un turno que solo pregunta o agradece (`wantsChange=false`) no dispara la corrección.

### 2.2 Refs de lo nuevo

La IA manda lo nuevo con ref `new` y el servidor le asigna el siguiente `new:N` libre. Además, un
ítem que llega con el ref de una actividad del borrador y un título sin ninguna palabra en común,
o con un ref nuevo repetido en la misma respuesta, recibe un ref libre en vez de sobrescribir.

Costo asumido: renombrar una actividad del borrador con un título totalmente distinto la agrega
como actividad aparte. Es el error menos dañino: no se pierde nada y la persona puede quitar la
que sobra.

### 2.3 Orden y plazo

`DayItem` gana dos campos opcionales, solo para lo flexible:

- `early`: "más temprano", "primero", "es urgente". Se ubica antes que los demás flexibles, en
  el primer hueco libre.
- `before` (`HH:MM`): "antes de las 3". Debe terminar a esa hora o antes. El plazo pesa más que
  el momento del día. Si no cabe antes, se ubica donde haya hueco y la tarjeta dice "No cupo
  antes de las 3:00 pm".

Orden de ubicación: `early`, luego los que tienen plazo (el más cercano primero), luego los que
tienen momento del día, luego del más largo al más corto. Algo con `early` o `before` nunca es
tarea sin hora. Los dos campos viven en el borrador; no se guardan en la base.

### 2.4 La IA ve el día ubicado

El servidor corre `planDay` antes de armar el prompt. Cada línea de `<dia_actual>` dice dónde
quedó: `queda 14:10–14:40` o `no cabe`. El pedido lleva `today` para respetar la hora actual solo
si el día es hoy. La IA usa esas horas para responder y no las copia en `start`.

### 2.5 Franja apartada

"De 12 a 2 almuerzo y descanso" es una actividad nueva, fija, con `solo=true`, aunque llegue como
corrección. Se guarda como evento visible en la agenda.

### 2.6 Verbos de `honestReply`

Se suman apartar, bloquear, mover, adelantar, ubicar, reacomodar, fijar, asignar y marcar.

## 3. Evaluación

`npm run probe:day [repeticiones] [eslabones]` corre un guion fijo de cuatro turnos (día completo,
franja de almuerzo, "más temprano" con pregunta, plazo) contra cada eslabón de la cadena y revisa
el horario resultante. El guion es inventado: no usa datos de personas.

## 4. Fuera de alcance

- Guardar `early`/`before` en la base o mostrarlos fuera del borrador.
- Preguntar "¿antes de qué hora?" cuando la persona da una razón sin plazo.
- Cambiar el orden de la cadena de modelos.
