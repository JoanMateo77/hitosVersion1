import { describe, expect, it } from 'vitest'
import { captureTarget, parseTaskInput } from '@/domain/taskInput'

// 2026-12-01 = martes
const TODAY = '2026-12-01'

describe('parseTaskInput', () => {
  it('reconoce duración y día y deja el título limpio', () => {
    expect(parseTaskInput('Renovar el SOAT 30 min jueves', TODAY)).toEqual({
      title: 'Renovar el SOAT',
      durationMin: 30,
      dueDate: '2026-12-03',
      tokens: [
        { kind: 'duration', label: '30 min' },
        { kind: 'due', label: 'jueves' },
      ],
    })
  })

  it.each([
    ['Leer 1 h', 60],
    ['Leer 2 horas', 120],
    ['Leer 1h30', 90],
    ['Leer 1 h 15 min', 75],
    ['Leer 1,5 h', 90],
    ['Leer media hora', 30],
    ['Leer 45m', 45],
  ])('%s → %i min', (text, minutes) => {
    const parsed = parseTaskInput(text, TODAY)
    expect(parsed.durationMin).toBe(minutes)
    expect(parsed.title).toBe('Leer')
  })

  it('ignora duraciones fuera de rango', () => {
    expect(parseTaskInput('Comprar 2 m de tela', TODAY)).toMatchObject({ durationMin: null, title: 'Comprar 2 m de tela' })
    expect(parseTaskInput('Viaje 20 h', TODAY).durationMin).toBe(null)
  })

  it('el día de la semana es el próximo; el mismo día cuenta como hoy', () => {
    expect(parseTaskInput('Pagar lunes', TODAY).dueDate).toBe('2026-12-07')
    expect(parseTaskInput('Pagar martes', TODAY).dueDate).toBe(TODAY)
    expect(parseTaskInput('Pagar el sábado', TODAY)).toMatchObject({ dueDate: '2026-12-05', title: 'Pagar' })
  })

  it('hoy, mañana y pasado mañana, con o sin tilde ni "para el"', () => {
    expect(parseTaskInput('Llamar hoy', TODAY).dueDate).toBe(TODAY)
    expect(parseTaskInput('Llamar manana', TODAY).dueDate).toBe('2026-12-02')
    expect(parseTaskInput('Llamar pasado mañana', TODAY).dueDate).toBe('2026-12-03')
    expect(parseTaskInput('Enviar informe para el miercoles', TODAY)).toMatchObject({
      title: 'Enviar informe',
      dueDate: '2026-12-02',
      tokens: [{ kind: 'due', label: 'miércoles' }],
    })
  })

  it('no confunde palabras que contienen un día', () => {
    expect(parseTaskInput('Revisar lunesada', TODAY).dueDate).toBe(null)
    expect(parseTaskInput('Comprar hoyuelo', TODAY).dueDate).toBe(null)
  })

  it('una ficha quitada devuelve su texto al título', () => {
    expect(parseTaskInput('Ver la serie del jueves', TODAY, new Set(['due']))).toMatchObject({
      title: 'Ver la serie del jueves',
      dueDate: null,
      tokens: [],
    })
  })

  it('si solo queda la fecha, todo es título', () => {
    expect(parseTaskInput('Mañana', TODAY)).toEqual({ title: 'Mañana', durationMin: null, dueDate: null, tokens: [] })
  })

  it('texto sin nada reconocible queda igual, recortado', () => {
    expect(parseTaskInput('  Llamar a Ana  ', TODAY)).toEqual({ title: 'Llamar a Ana', durationMin: null, dueDate: null, tokens: [] })
  })
})

describe('captureTarget', () => {
  it('hoy: "Hoy" y "Esta semana"', () => {
    const t = captureTarget(TODAY, TODAY)
    expect(t.label).toEqual({ day: 'Hoy', week: 'Esta semana' })
    expect(t.phrase).toEqual({ day: 'para hoy', week: 'para esta semana' })
    expect(t.weekStart).toBe('2026-11-30')
    expect(t.weekdayFrom).toBe(TODAY)
  })

  it('un día de otra semana se nombra y manda a esa semana', () => {
    const t = captureTarget('2026-12-11', TODAY)
    expect(t.label).toEqual({ day: 'Vie 11', week: 'Esa semana' })
    expect(t.phrase.day).toBe('para el viernes, 11 de diciembre')
    expect(t.weekStart).toBe('2026-12-07')
  })

  it('"viernes" es el de la semana para la que se anota; "mañana" sigue siendo mañana', () => {
    const from = captureTarget('2026-12-07', TODAY).weekdayFrom
    expect(parseTaskInput('Pagar viernes', TODAY, new Set(), from).dueDate).toBe('2026-12-11')
    expect(parseTaskInput('Pagar mañana', TODAY, new Set(), from).dueDate).toBe('2026-12-02')
  })
})
