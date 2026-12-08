import { language, t } from './i18n'

export function relativeTime(iso?: string): string {
  if (!iso) return t('never played')
  const diff = (new Date(iso).getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return t('just now')
  const rtf = new Intl.RelativeTimeFormat(language(), { numeric: 'auto' })
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day')
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / 86400 / 30), 'month')
  return rtf.format(Math.round(diff / 86400 / 365), 'year')
}

export function playtime(minutes: number): string {
  if (minutes <= 0) return t('Not played')
  if (minutes < 60) return t('{n} min', { n: minutes })
  const h = minutes / 60
  return t('{n} h', { n: h < 10 ? h.toFixed(1).replace('.0', '') : Math.round(h) })
}

export function bytes(n: number): string {
  const units = [t('B'), t('KB'), t('MB'), t('GB'), t('TB')]
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

export function date(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(language(), { day: 'numeric', month: 'long', year: 'numeric' })
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(language(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
