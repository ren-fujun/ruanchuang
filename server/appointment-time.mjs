// Campus calendars use the Shanghai time zone in both portals and the API.
export const CAMPUS_BANDS = [
  { label: '上午', start: 8 * 60, end: 12 * 60 },
  { label: '下午', start: 14 * 60, end: 18 * 60 },
  { label: '晚上', start: 19 * 60, end: 22 * 60 },
]
const offset = 8 * 60 * 60 * 1000
const minuteMs = 60 * 1000
export const campusDate = (time = Date.now()) => new Date(new Date(time).getTime() + offset).toISOString().slice(0, 10)
export const minuteLabel = (time) => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`
export const campusMinute = (time) => Math.floor(((new Date(time).getTime() + offset) % (24 * 60 * minuteMs)) / minuteMs)
export const campusIso = (day, time) => new Date(`${day}T${minuteLabel(time)}:00+08:00`).toISOString()
export const shiftDay = (day, delta) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}
export const weekStart = (day = campusDate()) => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return shiftDay(day, -((weekday + 6) % 7))
}
