export type SchedulePack = { version: string; policies: { id: string }[] }
export type WeekWindow = { days: number[]; start: string; end: string; policyId: string }
export type Week = { version: 2; windows: WeekWindow[] }
export const MAX_WINDOWS: number
export const weekdays: string[]
export function readSchedule(value: unknown, pack: SchedulePack): Week | null
export function suggestWindow(windows: WeekWindow[], pack: SchedulePack): WeekWindow | null
export function weekSegments(
  windows: WeekWindow[],
): { index: number; start: number; end: number }[][]
export function clockLabel(time: number): string
export function scheduleWindow(
  plan: Week,
  now?: number,
): { active: boolean; next: number; current: WeekWindow | null; upcoming: WeekWindow | null }
export function scheduleWindow(
  plan: null,
  now?: number,
): { active: false; next: null; current: null; upcoming: null }
export function inspectWeek<T>(plan: Week, inspect: (window: WeekWindow) => T): T[]
