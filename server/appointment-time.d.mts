export const CAMPUS_BANDS: readonly { label: string; start: number; end: number }[]
export function campusDate(time?: string | number | Date): string
export function campusMinute(time: string | number | Date): number
export function minuteLabel(time: number): string
export function campusIso(day: string, time: number): string
export function shiftDay(day: string, delta: number): string
export function weekStart(day?: string): string
