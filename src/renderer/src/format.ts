const rtf = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' })

export function relativeTime(iso?: string): string {
  if (!iso) return 'ещё не запускалась'
  const diff = (new Date(iso).getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return 'только что'
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day')
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / 86400 / 30), 'month')
  return rtf.format(Math.round(diff / 86400 / 365), 'year')
}

export function playtime(minutes: number): string {
  if (minutes <= 0) return 'Не играли'
  if (minutes < 60) return `${minutes} мин`
  const h = minutes / 60
  return `${h < 10 ? h.toFixed(1).replace('.0', '') : Math.round(h)} ч`
}

export function bytes(n: number): string {
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ']
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

export function date(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
