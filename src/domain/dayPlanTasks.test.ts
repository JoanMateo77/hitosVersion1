import { describe, expect, it, vi } from 'vitest'
import { freeMinutes, isAddOnly, mergeAiItems, planDay, planToOps, type DayItem, type DayOp } from '@/domain/dayPlan'
import { runOps, undoOps, type DayOpExecutors } from '@/domain/dayOps'
import { buildDayPrompt, mondayOf, parseDayReply, readDate, readDayItem, type DayAiContext } from '@/domain/dayPlanAi'

// 2026-12-01 = martes; su semana empieza el lunes 2026-11-30.
const DATE = '2026-12-01'

const item = (over: Partial<DayItem>): DayItem => ({
  ref: 'new:1',
  source: 'new',
  title: 'Algo',
  fixed: false,
  start: null,
  durationMin: 30,
  window: null,
  mode: 'focus',
  goalId: null,
  together: null,
  untimed: false,
  ...over,
})

const meeting = item({ ref: 'event:e1', source: 'event', title: 'Reunión', fixed: true, start: '09:00', originalStart: '09:00', durationMin: 60 })
const dayTask = item({ ref: 'task:t1', source: 'task', title: 'Pagar luz', start: '15:00', originalStart: '15:00', durationMin: 15 })

const ctx = (over: Partial<DayAiContext> = {}): DayAiContext => ({
  date: DATE,
  now: '08:00',
  today: true,
  dayStart: '06:00',
  dayEnd: '22:00',
  items: [meeting, dayTask],
  goals: [],
  week: [
    { id: 'w1', title: 'Enviar informe', durationMin: 60, area: 'carrera', due: '2026-12-04' },
    { id: 'w2', title: 'Revisar la moto', durationMin: null, area: null, due: null },
  ],
  ...over,
})

const reply = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  reply: 'Te propongo esto.',
  items,
  questions: [],
  assumptions: [],
  removed: [],
  limits: { start: '', end: '' },
  wantsChange: true,
  ...extra,
})

describe('IA del día con tareas', () => {
  it('el prompt lleva la capacidad que calcula el código y las tareas de la semana', () => {
    const prompt = buildDayPrompt(ctx(), [], 'trae el informe')
    expect(prompt).toContain('<capacidad>quedan')
    expect(prompt).toContain('task:w1 | Enviar informe | 60 min | plazo 2026-12-04 | área carrera')
    expect(prompt).toContain('task:t1 | Pagar luz')
    expect(prompt).not.toContain('No opines si alcanza el tiempo')
  })

  it('una tarea que ya está en el día no se repite en <semana>', () => {
    const prompt = buildDayPrompt(ctx({ items: [item({ ref: 'task:w1', source: 'task', title: 'Enviar informe', fromWeek: '2026-11-30' })] }), [], 'x')
    expect(prompt.match(/task:w1/g)).toHaveLength(1)
  })

  it('trae una tarea de la semana por su ref y la marca con su semana', () => {
    const r = parseDayReply(reply([{ ref: 'task:w1', title: 'Otra cosa', fixed: false, durationMin: 60, mode: 'focus', untimed: false }]), ctx())
    const brought = r?.items.find((i) => i.ref === 'task:w1')
    expect(brought).toMatchObject({ source: 'task', title: 'Enviar informe', fromWeek: '2026-11-30', due: '2026-12-04', durationMin: 60 })
  })

  it('ignora una tarea que no llegó en el contexto', () => {
    const r = parseDayReply(reply([{ ref: 'task:ajena', title: 'X', fixed: false, durationMin: 30, mode: 'focus', untimed: false }]), ctx())
    expect(r?.items.some((i) => i.ref === 'task:ajena')).toBe(false)
  })

  it('una tarea de la semana sin duración anota el supuesto', () => {
    const r = parseDayReply(reply([{ ref: 'task:w2', title: 'Revisar la moto', fixed: false, mode: 'physical', untimed: false }]), ctx())
    expect(r?.assumptions).toContain('Supuse 30 min para Revisar la moto')
  })

  it('lo nuevo puede traer plazo y quedar para la semana', () => {
    const r = parseDayReply(
      reply([
        { ref: 'new', title: 'Llamar al banco', fixed: false, mode: 'focus', untimed: false, scope: 'week', due: '2026-12-04', durationMin: 15 },
        { ref: 'new', title: 'Comprar pan', fixed: false, mode: 'routine', untimed: true, due: '2026-11-01' },
      ]),
      ctx(),
    )
    const [bank, bread] = r!.items.filter((i) => i.source === 'new')
    expect(bank).toMatchObject({ scope: 'week', untimed: true, due: '2026-12-04' })
    // Un plazo pasado no vale.
    expect(bread.due).toBeUndefined()
    expect(bread.durationGiven).toBe(false)
  })

  it('quitar una tarea traída la devuelve a la semana', () => {
    const brought = item({ ref: 'task:w1', source: 'task', title: 'Enviar informe', fromWeek: '2026-11-30' })
    const r = parseDayReply(reply([], { removed: ['task:w1'] }), ctx({ items: [meeting, brought] }))
    expect(r?.items.some((i) => i.ref === 'task:w1')).toBe(false)
    expect(mergeAiItems([meeting, brought], r!.items).some((i) => i.ref === 'task:w1')).toBe(false)
  })

  it('mergeAiItems suma lo traído en la respuesta', () => {
    const brought = item({ ref: 'task:w1', source: 'task', title: 'Enviar informe', fromWeek: '2026-11-30' })
    expect(mergeAiItems([meeting], [meeting, brought]).map((i) => i.ref)).toEqual(['event:e1', 'task:w1'])
  })

  it('readDayItem acepta tareas, plazo y semana, y rechaza fechas imposibles', () => {
    expect(readDayItem({ ...dayTask, due: '2026-12-04', fromWeek: '2026-11-30' })).toMatchObject({ source: 'task', due: '2026-12-04', fromWeek: '2026-11-30' })
    expect(readDate('2026-02-31')).toBeNull()
    expect(mondayOf('2026-12-06')).toBe('2026-11-30')
  })
})

describe('ubicar y guardar tareas', () => {
  const brought = item({ ref: 'task:w1', source: 'task', title: 'Enviar informe', durationMin: 60, fromWeek: '2026-11-30' })

  it('una tarea traída se ubica como lo nuevo y se guarda con scheduleTask', () => {
    const items = [meeting, dayTask, brought]
    const plan = planDay({ items, nowMin: 8 * 60 })
    const placed = plan.placed.find((p) => p.ref === 'task:w1')
    expect(placed?.status).toBe('new')
    const ops = planToOps(plan, items, [])
    expect(ops).toContainEqual({ kind: 'scheduleTask', ref: 'task:w1', taskId: 'w1', start: placed!.start, prevStart: null, fromWeek: '2026-11-30' })
  })

  it('traer de la semana no cuenta como solo agregar: en "Aplicar solo" pide revisión', () => {
    const items = [brought]
    expect(isAddOnly(planToOps(planDay({ items, nowMin: null }), items, []))).toBe(false)
  })

  it('mover una tarea del día guarda su hora de antes', () => {
    const moved = { ...dayTask, start: '17:00' }
    const ops = planToOps(planDay({ items: [moved], nowMin: null }), [moved], [])
    expect(ops).toEqual([{ kind: 'scheduleTask', ref: 'task:t1', taskId: 't1', start: '17:00', prevStart: '15:00', fromWeek: null }])
  })

  it('una tarea traída sin hora pasa al día sin hora', () => {
    const untimed = { ...brought, untimed: true }
    const ops = planToOps(planDay({ items: [untimed], nowMin: null }), [untimed], [])
    expect(ops).toEqual([{ kind: 'scheduleTask', ref: 'task:w1', taskId: 'w1', start: null, prevStart: null, fromWeek: '2026-11-30' }])
  })

  it('createTask guarda duración, plazo y semana; sin duración dicha no inventa una', () => {
    const items = [
      item({ ref: 'new:1', title: 'Banco', untimed: true, scope: 'week', durationMin: 15, due: '2026-12-04' }),
      item({ ref: 'new:2', title: 'Pan', untimed: true, durationGiven: false }),
    ]
    expect(planToOps(planDay({ items, nowMin: null }), items, [])).toEqual([
      { kind: 'createTask', ref: 'new:1', title: 'Banco', area: null, durationMin: 15, due: '2026-12-04', scope: 'week' },
      { kind: 'createTask', ref: 'new:2', title: 'Pan', area: null, durationMin: null, due: null, scope: 'day' },
    ])
  })

  it('freeMinutes descuenta lo ubicado desde ahora y no los hábitos', () => {
    const habit = item({ ref: 'habit:h:0', source: 'habit', start: '10:00', originalStart: '10:00', durationMin: 15 })
    const items = [meeting, habit]
    const plan = planDay({ items, nowMin: 8 * 60 })
    // 08:00–22:00 = 840 min, menos la reunión de 60.
    expect(freeMinutes(plan, items, { nowMin: 8 * 60 })).toBe(780)
  })
})

describe('deshacer scheduleTask', () => {
  function executors() {
    const calls: string[] = []
    const ex = {
      scheduleTask: vi.fn(async (op: Extract<DayOp, { kind: 'scheduleTask' }>) => void calls.push(`schedule:${op.taskId}:${op.start}`)),
      unscheduleTask: vi.fn(async (id: string, week: string) => void calls.push(`unschedule:${id}:${week}`)),
    } as unknown as DayOpExecutors
    return { ex, calls }
  }

  it('lo traído vuelve a su semana; lo del día vuelve a su hora', async () => {
    const { ex, calls } = executors()
    const ops: DayOp[] = [
      { kind: 'scheduleTask', ref: 'task:w1', taskId: 'w1', start: '10:00', prevStart: null, fromWeek: '2026-11-30' },
      { kind: 'scheduleTask', ref: 'task:t1', taskId: 't1', start: '17:00', prevStart: '15:00', fromWeek: null },
    ]
    const { done } = await runOps(ops, ex)
    await undoOps(done, ex)
    expect(calls).toEqual(['schedule:w1:10:00', 'schedule:t1:17:00', 'schedule:t1:15:00', 'unschedule:w1:2026-11-30'])
  })
})
