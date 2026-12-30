import { describe, expect, it } from 'vitest'
import { groupByUser, isPushEndpoint, localNow, MAX_DEVICES } from '../../supabase/functions/send-reminders/reminders'

describe('localNow', () => {
  const at = new Date('2026-12-30T04:30:00Z')
  it('da la fecha y los minutos del día en la zona de la persona', () => {
    expect(localNow('America/Bogota', at)).toEqual({ date: '2026-12-29', minutes: 23 * 60 + 30 })
  })
  it('la medianoche es el minuto 0 del día nuevo', () => {
    expect(localNow('America/Bogota', new Date('2026-12-30T05:00:00Z'))).toEqual({ date: '2026-12-30', minutes: 0 })
  })
  it('una zona inválida o vacía usa UTC en vez de fallar', () => {
    for (const tz of ['No/Existe', '', null]) expect(localNow(tz, at)).toEqual({ date: '2026-12-30', minutes: 270 })
  })
})

describe('isPushEndpoint', () => {
  it('acepta los servicios de los navegadores', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-by3p.notify.windows.com/w/?token=abc',
    ]) expect(isPushEndpoint(url)).toBe(true)
  })
  it('rechaza cualquier otra dirección', () => {
    for (const url of [
      'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com',
      'https://evilpush.apple.com/x', 'https://a@evil.com/x', 'https://fcm.googleapis.com:8443/x', 'https://169.254.169.254/', 'no es url',
    ]) expect(isPushEndpoint(url)).toBe(false)
  })
})

describe('groupByUser', () => {
  const sub = (user_id: string, n: number) => ({ user_id, endpoint: `https://fcm.googleapis.com/${n}`, p256dh: 'k', auth: 'a' })
  it('junta los dispositivos de cada persona y descarta direcciones ajenas', () => {
    const groups = groupByUser([sub('a', 1), sub('b', 2), sub('a', 3), { ...sub('b', 4), endpoint: 'https://evil.com' }])
    expect([...groups].map(([user, subs]) => [user, subs.length])).toEqual([['a', 2], ['b', 1]])
  })
  it('una cuenta no pasa del tope de dispositivos', () => {
    expect(groupByUser(Array.from({ length: 50 }, (_, i) => sub('a', i))).get('a')).toHaveLength(MAX_DEVICES)
  })
})
