import { useEffect, useState } from 'react'
import { usePhotoImage } from '../../hooks/useTracking'

/** A progress photo, fetched with the session rather than a public URL. */
export function PhotoImage({ id, alt }: { id: string; alt: string }) {
  const image = usePhotoImage(id)
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!image.data) return
    const next = URL.createObjectURL(image.data)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [image.data])

  if (image.isError) return <div className="photo-frame photo-missing">Couldn’t load</div>
  if (!url) return <div className="photo-frame analytics-skeleton" aria-hidden="true" />
  return <img className="photo-frame" src={url} alt={alt} />
}
