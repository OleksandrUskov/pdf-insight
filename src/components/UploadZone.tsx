import { useEffect, useEffectEvent, useId, useState, type ChangeEvent } from 'react'

interface UploadZoneProps {
  onFile: (file: File) => void
  onTooManyFiles: () => void
  disabled?: boolean
}

/** Whether a drag carries files from the disk, rather than text or a link from the page. */
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false

/** The page has one upload zone; other parts of the page return focus to its input by this id. */
export const UPLOAD_INPUT_ID = 'pdf-file'

/**
 * Drag and drop plus a real file input. The input stays in the tab order (it is only visually
 * hidden), so the keyboard and screen readers get the browser's native file picker.
 *
 * A file may be dropped anywhere on the page, not only on the zone. Left to itself, the browser
 * opens a PDF dropped beside the zone in place of the app, and the result on screen is gone. While
 * a file is dragged over the page, the zone is highlighted.
 */
export function UploadZone({ onFile, onTooManyFiles, disabled = false }: UploadZoneProps) {
  const inputId = UPLOAD_INPUT_ID
  const hintId = useId()
  const [isDragging, setIsDragging] = useState(false)

  const takeFiles = (files: FileList | null | undefined) => {
    if (!files || files.length === 0) return
    const [file] = files
    if (files.length > 1 || !file) {
      onTooManyFiles()
      return
    }
    onFile(file)
  }

  const onDrop = useEffectEvent((files: FileList | undefined) => {
    if (!disabled) takeFiles(files)
  })
  const dropEffect = useEffectEvent(() => (disabled ? 'none' : 'copy'))

  useEffect(() => {
    // dragenter and dragleave fire for every element the pointer crosses, so they are counted.
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      depth += 1
      setIsDragging(true)
    }
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setIsDragging(false)
    }
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      // Taking the drag over is what keeps the browser from opening the file itself.
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = dropEffect()
    }
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth = 0
      setIsDragging(false)
      onDrop(event.dataTransfer?.files)
    }

    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    takeFiles(event.target.files)
    // Picking the same file again must fire a change event too.
    event.target.value = ''
  }

  const className = [
    'upload-zone',
    isDragging && !disabled ? 'upload-zone--dragging' : '',
    disabled ? 'upload-zone--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={className}>
      <input
        id={inputId}
        className="visually-hidden"
        type="file"
        accept="application/pdf,.pdf"
        aria-describedby={hintId}
        disabled={disabled}
        onChange={handleChange}
      />
      <label htmlFor={inputId} className="upload-zone__label">
        <span className="upload-zone__title">Przeciągnij plik PDF tutaj</span>
        <span className="upload-zone__action">albo wybierz go z dysku</span>
      </label>
      <p id={hintId} className="upload-zone__hint">
        Tylko pliki PDF, maksymalnie 10 MB.
      </p>
    </div>
  )
}
