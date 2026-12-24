import { describe, expect, it } from 'vitest'
import { approval, budgetLevel, countdown, findSimilar, mapsSearch, nextBooking, planDays, similarNames, sortItems, telHref, timeLabel } from '../src/features/plan/logic'
import type { Booking, Place, PlanItem } from '../src/lib/types'

const S = '2027-01-02', E = '2027-01-07'
const item = (id: string, day: string, time: string | null): PlanItem => ({ id, day, time, title: id, place_id: null, notes: null, maps_url: null, created_by: 'a', created_at: '2026-12-24T10:00:00Z' })

describe('countdown', () => {
  it.each([
    ['2026-12-24', '9 days to go'], ['2027-01-01', '1 day to go'], ['2027-01-02', 'Day 1 of 6'],
    ['2027-01-03', 'Day 2 of 6'], ['2027-01-07', 'Day 6 of 6'], ['2027-01-08', 'Trip finished'],
  ])('%s -> %s', (today, text) => expect(countdown(S, E, today)).toBe(text))
})

describe('plan order', () => {
  const items = [item('any', S, null), item('late', S, '18:00'), item('early', S, '07:30'), item('before', '2027-01-01', null)]
  it('sorts by day and time, untimed last', () => expect(sortItems(items).map((i) => i.id)).toEqual(['before', 'early', 'late', 'any']))
  it('shows every trip day and keeps items outside the dates', () => {
    const days = planDays([...items, item('after', '2027-01-09', '10:00')], { start_date: S, end_date: E })
    expect(days).toHaveLength(8)
    expect(days.filter((d) => !d.inTrip).map((d) => d.day)).toEqual(['2027-01-01', '2027-01-09'])
    expect(days.flatMap((d) => d.items)).toHaveLength(5)
  })
})

it('approves a place at 3 different people', () => {
  const v = (...ids: string[]) => ids.map((member_id) => ({ place_id: 'p', member_id }))
  expect(approval('p', [...v('a', 'b'), { place_id: 'q', member_id: 'c' }], 'a')).toEqual({ voters: ['a', 'b'], count: 2, approved: false, mine: true })
  expect(approval('p', v('a', 'b', 'b'), 'c')).toMatchObject({ approved: false, mine: false })
  expect(approval('p', v('a', 'b', 'c'), 'd')).toMatchObject({ count: 3, approved: true })
})

it.each([
  ['+91 98220-12345', 'tel:+919822012345'], ['(02358) 234567', 'tel:02358234567'], ['+91 (0)98220 12345', 'tel:+919822012345'],
  ['98220 12345 / 98220 54321', 'tel:9822012345'], ['98220 12345 ext 12', 'tel:9822012345'], ['555 0100', 'tel:5550100'],
  ['javascript:alert(1)', null], ['ask Ramesh', null], ['', null], [null, null], ['9822012345 9822054321', null],
])('phone %s -> %s', (text, href) => expect(telHref(text)).toBe(href))

describe('similar place names', () => {
  it.each([
    ['Ganpatipule Beach', 'ganpatipule  beach', true], ['Ganpatipule', 'Ganpatipule Beach', true], ['Ganapatipule beach', 'Ganpatipule Beach', true],
    ['Harnai fort', 'Harnai beach', false], ['Murud beach', 'Guhagar beach', false], ['Beach', 'Guhagar beach', false], ['', 'Murud', false], ['गणपतीपुळे', 'गणपतीपुळे', true],
  ])('%s / %s -> %s', (a, b, same) => expect(similarNames(a, b)).toBe(same))
  it('does not compare a place with itself', () => {
    const p = { id: 'p', name: 'Murud' } as Place
    expect(findSimilar('Murud', [p], 'p')).toEqual([])
    expect(findSimilar('murud', [p])).toEqual([p])
  })
})

it('builds labels and links', () => {
  expect([timeLabel('00:05'), timeLabel('12:00:00'), timeLabel('18:30')]).toEqual(['12:05 am', '12:00 pm', '6:30 pm'])
  expect(mapsSearch('Fish & chips', null)).toBe('https://www.google.com/maps/search/?api=1&query=Fish%20%26%20chips')
  expect([budgetLevel(79, 100), budgetLevel(80, 100), budgetLevel(100, 100), budgetLevel(101, 100)]).toEqual(['ok', 'near', 'near', 'over'])
})

it('finds the next check-in, still showing today\'s', () => {
  const b = (id: string, check_in: string | null) => ({ id, check_in }) as Booking
  const list = [b('none', null), b('late', '2027-01-05T12:00'), b('today', '2027-01-03T11:00'), b('old', '2027-01-02T13:00')]
  expect(nextBooking(list, '2027-01-03')?.id).toBe('today')
  expect(nextBooking(list, '2027-01-06')).toBeNull()
})
