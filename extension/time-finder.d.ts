import type { WeekWindow } from './schedule.js'

export type TimeRange = { start: number; end: number }
export type TimeSegment = TimeRange & { row: number; eligible: boolean; ok: boolean }
export type TimeDay = TimeRange & { minutes: number; segments: TimeSegment[] }
export type TimeSlot = TimeRange & { until: number }
export type TimeForecast = TimeRange & {
  days: TimeDay[]
  ranges: TimeRange[]
  slots: TimeSlot[]
  longest: number
}
export function findTime(options: {
  windows: WeekWindow[]
  matches: boolean[]
  minutes: number
  now?: number
  hours?: [number, number]
}): TimeForecast
export function timeOffset(ms: number): string
export function choiceOffset(day: TimeRange, start: number): string
export function calendarEvent(start: number, end: number): string
