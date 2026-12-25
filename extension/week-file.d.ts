import type { SchedulePack, Week, WeekWindow } from './schedule.js'
export type WeekDocument = {
  kind: 'aegis-week'
  version: 1
  rulePackVersion: string
  windows: WeekWindow[]
}
export const MAX_WEEK_BYTES: number
export function readWeekFile(raw: string, pack: SchedulePack): Week
export function validateWeek(value: unknown, pack: SchedulePack): Week
export function weekDocument(plan: Week, pack: SchedulePack): WeekDocument
export function writeWeekFile(plan: Week, pack: SchedulePack): string
