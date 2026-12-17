import { HardDriveDownload, Link2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isShareFile } from '../../../shared/share'
import { useStore } from '../store'
import { t } from '../i18n'

const types = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? [])
/** Files or folders from the file manager. */
const hasFiles = (e: DragEvent) => types(e).includes('Files')
/** A link dragged from a browser (no files). */
const hasLink = (e: DragEvent) => !hasFiles(e) && types(e).includes('text/uri-list')
const accepts = (e: DragEvent) => hasFiles(e) || hasLink(e)

/** First http(s) link of a text/uri-list (lines starting with # are comments). */
function droppedLink(e: DragEvent): string | null {
  const list = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || ''
  return list.split(/\r?\n/).map((l) => l.trim()).find((l) => /^https?:\/\//i.test(l)) ?? null
}

/**
 * Window-wide drop target: drop an archive, installer, executable, .app or game folder to install it,
 * or a link (to a game manifest, game folder, repository or catalog) to add it by link.
 */
export function DropZone() {
  const { startImport, openLink } = useStore()
  const [over, setOver] = useState<'files' | 'link' | null>(null)
  const depth = useRef(0)

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depth.current++
      setOver(hasFiles(e) ? 'files' : 'link')
    }
    const leave = (e: DragEvent) => {
      if (!accepts(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setOver(null)
    }
    const overFn = (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = hasFiles(e) ? 'copy' : 'link'
    }
    const drop = (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depth.current = 0
      setOver(null)
      if (hasLink(e)) {
        const link = droppedLink(e)
        if (link) openLink(link)
        return
      }
      const item = e.dataTransfer?.items?.[0]
      const file = e.dataTransfer?.files?.[0]
      if (!file) return
      const isDirectory = item?.webkitGetAsEntry?.()?.isDirectory ?? false
      // Electron gives the real path; in the browser mock we only know the name.
      const path = window.launchplayHost?.pathForFile(file) || file.name
      // A friend's library share opens like a link.
      if (!isDirectory && isShareFile(file.name)) {
        openLink(path)
        return
      }
      startImport(path, { name: file.name, sizeBytes: isDirectory ? undefined : file.size, isDirectory })
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', overFn)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', overFn)
      window.removeEventListener('drop', drop)
    }
  }, [startImport, openLink])

  if (!over) return null
  return (
    <div className="dropzone">
      <div className="dropzone-card">
        <div className="dropzone-icon">{over === 'link' ? <Link2 size={34} /> : <HardDriveDownload size={34} />}</div>
        <h2>{over === 'link' ? t('Drop to add by link') : t('Drop to install')}</h2>
        <p>{over === 'link' ? t('A link to a game manifest, a game folder, a GitHub repository or a catalog') : t('An archive, installer, executable, .app or a game folder')}</p>
      </div>
    </div>
  )
}
