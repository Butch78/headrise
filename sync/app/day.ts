// Dates by name. Apart from the rest, so that the Worker can use them without the app.

/** The date where you are, some days ago. */
export const dayName = (now: Date, ago = 0): string => {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`
}
