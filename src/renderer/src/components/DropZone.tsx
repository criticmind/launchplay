import { HardDriveDownload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { t } from '../i18n'

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')

/** Window-wide drop target: drop an archive, installer, executable, .app or game folder to install it. */
export function DropZone() {
  const { startImport } = useStore()
  const [over, setOver] = useState(false)
  const depth = useRef(0)

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current++
      setOver(true)
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setOver(false)
    }
    const overFn = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current = 0
      setOver(false)
      const item = e.dataTransfer?.items?.[0]
      const file = e.dataTransfer?.files?.[0]
      if (!file) return
      const isDirectory = item?.webkitGetAsEntry?.()?.isDirectory ?? false
      // Electron gives the real path; in the browser mock we only know the name.
      const path = window.launchplayHost?.pathForFile(file) || file.name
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
  }, [startImport])

  if (!over) return null
  return (
    <div className="dropzone">
      <div className="dropzone-card">
        <div className="dropzone-icon">
          <HardDriveDownload size={34} />
        </div>
        <h2>{t('Drop to install')}</h2>
        <p>{t('An archive, installer, executable, .app or a game folder')}</p>
      </div>
    </div>
  )
}
