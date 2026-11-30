import { useId, useState, type ChangeEvent, type DragEvent } from 'react'

interface UploadZoneProps {
  onFile: (file: File) => void
  onTooManyFiles: () => void
  disabled?: boolean
}

/**
 * Drag and drop plus a real file input. The input stays in the tab order (it is only visually
 * hidden), so the keyboard and screen readers get the browser's native file picker.
 */
export function UploadZone({ onFile, onTooManyFiles, disabled = false }: UploadZoneProps) {
  const inputId = useId()
  const hintId = useId()
  const [isDragging, setIsDragging] = useState(false)

  const takeFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const [file] = files
    if (files.length > 1 || !file) {
      onTooManyFiles()
      return
    }
    onFile(file)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!disabled) setIsDragging(true)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (!disabled) takeFiles(event.dataTransfer.files)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    takeFiles(event.target.files)
    // Picking the same file again must fire a change event too.
    event.target.value = ''
  }

  const className = [
    'upload-zone',
    isDragging ? 'upload-zone--dragging' : '',
    disabled ? 'upload-zone--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={className}
      onDragOver={handleDragOver}
      onDragLeave={() => {
        setIsDragging(false)
      }}
      onDrop={handleDrop}
    >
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
