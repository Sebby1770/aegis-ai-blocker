import { createContext, useContext } from 'react'
import type { WeekHistory, weekEdit } from './week'
export const WeekContext = createContext<
  [WeekHistory, React.Dispatch<Parameters<typeof weekEdit>[1]>] | null
>(null)
export function useWeek() {
  const value = useContext(WeekContext)
  if (!value) throw Error('Week provider is missing')
  return value
}
