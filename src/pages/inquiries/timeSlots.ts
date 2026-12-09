/** Half-hour appointment slots from 8:00 AM to 6:30 PM — value is 24-hour "HH:mm", label is for display. */
export const TIME_SLOTS = Array.from({ length: 22 }, (_, i) => {
  const hour = Math.floor(i / 2) + 8
  const min  = i % 2 === 0 ? '00' : '30'
  const h12  = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour
  const label = `${h12}:${min} ${hour >= 12 ? 'PM' : 'AM'}`
  return { value: `${String(hour).padStart(2, '0')}:${min}`, label }
})
