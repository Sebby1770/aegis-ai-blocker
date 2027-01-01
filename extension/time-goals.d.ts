export const MAX_TIME_SITES: number
export type TimeGoal = { host: string; blocked: boolean }
export function timeGoals(allow: string, block: string): TimeGoal[]
