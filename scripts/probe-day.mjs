// Corre una conversación fija de "Organizar el día" contra cada eslabón de la
// cadena de IA y revisa el horario que resulta en cada turno. Sirve para medir
// un cambio de prompt o de modelo antes de publicarlo.
// Uso: node --env-file=.env scripts/probe-day.mjs [repeticiones, por defecto 1] [eslabones, por defecto todos]
// El guion es inventado: no manda datos de personas ni imprime claves.
import { build } from 'esbuild'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const tries = Math.max(1, Number(process.argv[2]) || 1)
const maxLinks = Number(process.argv[3]) || Infinity
const NOW = '11:30'
const DATE = '2026-11-30'

const habit = (ref, title, start) => ({ ref, source: 'habit', title, fixed: false, start, originalStart: start, durationMin: 5, window: null, mode: 'routine', goalId: null, together: null, untimed: false })
const BASE_ITEMS = [habit('habit:h1:0', 'Leer mi frase del día', '06:20'), habit('habit:h2:0', 'Beber agua', '14:00'), habit('habit:h2:1', 'Beber agua', '16:00')]

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
const find = (rows, word) => rows.find((r) => r.title.toLowerCase().includes(word))
const overlap = (a, b) => minutes(a.start) < minutes(b.end) && minutes(b.start) < minutes(a.end)
const lunchIsFree = (rows) => {
  const lunch = find(rows, 'almuerzo')
  return Boolean(lunch) && lunch.start === '12:00' && rows.every((r) => r === lunch || !overlap(r, lunch))
}

/** Cada turno: lo que escribe la persona y lo que debe cumplir el horario resultante. */
const TURNS = [
  {
    say: 'Hoy tengo que escribir el informe del proyecto, revisar y agrupar los pendientes del equipo, actualizar mis actividades en la plataforma, pedir la cita del banco, ir al gimnasio a las 8 de la noche y hacer el taller a las 6 de la tarde',
    checks: {
      'gimnasio a las 20:00': (rows) => find(rows, 'gimnasio')?.start === '20:00',
      'taller a las 18:00': (rows) => find(rows, 'taller')?.start === '18:00',
      'informe con hora': (rows) => Boolean(find(rows, 'informe')),
    },
  },
  {
    say: 'me gusta pero de 12pm a 2 pm almuerzo y descanso',
    checks: {
      'almuerzo de 12:00 a 14:00': (rows) => find(rows, 'almuerzo')?.start === '12:00' && find(rows, 'almuerzo')?.end === '14:00',
      'nada más en esa franja': lunchIsFree,
      'el informe sigue en el día': (rows) => Boolean(find(rows, 'informe')),
    },
  },
  {
    say: 'donde queda el gimnasio y la cita del banco debe ser mas temprano porque debo enviar un papel hoy',
    checks: {
      'el banco va antes que el informe': (rows) => {
        const bank = find(rows, 'banc')
        const report = find(rows, 'informe')
        return Boolean(bank && report) && minutes(bank.start) < minutes(report.start)
      },
      'responde la hora del gimnasio': (_rows, reply) => /8(:00)?\s*(pm|p\.\s?m\.|de la noche)/i.test(reply),
      'el almuerzo sigue libre': lunchIsFree,
    },
  },
  {
    say: 'los pendientes del equipo tienen que quedar antes de las 4',
    checks: {
      'pendientes terminan antes de las 16:00': (rows) => {
        const row = find(rows, 'pendientes')
        return Boolean(row) && minutes(row.end) <= 16 * 60
      },
      'el almuerzo sigue libre': lunchIsFree,
    },
  },
]

const out = mkdtempSync(join(tmpdir(), 'probe-day-'))
try {
  const src = (path) => JSON.stringify(resolve('src', path))
  const entry = join(out, 'entry.ts')
  writeFileSync(
    entry,
    [
      `export { parseChain, createModelChain, realChainOptions } from ${src('server/aiChain.ts')}`,
      `export { createGoalPlanner } from ${src('server/goalPlanner.ts')}`,
      `export { applyLimits } from ${src('domain/dayPlanAi.ts')}`,
      `export { planDay, mergeAiItems, DAY_DEFAULTS } from ${src('domain/dayPlan.ts')}`,
    ].join('\n'),
  )
  const file = join(out, 'bundle.mjs')
  await build({ entryPoints: [entry], bundle: true, outfile: file, format: 'esm', platform: 'node', logLevel: 'error' })
  const m = await import(pathToFileURL(file).href)

  const links = m.parseChain(process.env).slice(0, maxLinks)
  if (links.length === 0) {
    console.log('No hay eslabones: define GEMINI_API_KEY, GROQ_API_KEY u OPENROUTER_API_KEY.')
    process.exit(1)
  }

  for (const link of links) {
    for (let t = 1; t <= tries; t++) {
      console.log(`\n== ${link.label} · corrida ${t}`)
      const notes = []
      const chain = m.createModelChain([link], { ...m.realChainOptions(), log: (line) => notes.push(line), budgetMs: 30_000 })
      const planner = m.createGoalPlanner(chain, (line) => notes.push(line))
      let items = BASE_ITEMS
      let limits = { dayStart: m.DAY_DEFAULTS.dayStart, dayEnd: m.DAY_DEFAULTS.dayEnd }
      const history = []
      let passed = 0
      let total = 0
      for (const [index, turn] of TURNS.entries()) {
        let reply
        try {
          reply = await planner.day({ date: DATE, now: NOW, today: true, ...limits, items, goals: [] }, history, turn.say)
        } catch (err) {
          console.log(`  turno ${index + 1}: sin respuesta (${err.message})`)
          break
        }
        items = m.mergeAiItems(items, reply.items)
        limits = m.applyLimits(limits, reply.limits)
        history.push({ role: 'user', text: turn.say }, { role: 'coach', text: reply.reply })
        const plan = m.planDay({ items, nowMin: minutes(NOW), ...limits })
        const byRef = new Map(items.map((i) => [i.ref, i]))
        const rows = plan.placed
          .filter((p) => byRef.get(p.ref)?.source === 'new')
          .map((p) => ({ title: byRef.get(p.ref).title, start: p.start, end: p.end }))
          .sort((a, b) => a.start.localeCompare(b.start))
        console.log(`  turno ${index + 1}: «${reply.reply}»`)
        console.log(`    ${rows.map((r) => `${r.start}–${r.end} ${r.title}`).join(' | ') || '(nada con hora)'}`)
        for (const [name, check] of Object.entries(turn.checks)) {
          const ok = check(rows, reply.reply) === true
          total += 1
          if (ok) passed += 1
          console.log(`    ${ok ? 'ok  ' : 'FALLA'} ${name}`)
        }
      }
      for (const line of notes) console.log(`  ${line}`)
      console.log(`  resultado: ${passed}/${total}`)
    }
  }
} finally {
  rmSync(out, { recursive: true, force: true })
}
