import { useRef, useState } from 'react'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { IconButton } from '../../components/IconButton'
import { SectionHeader } from '../../components/PageHeader'
import { PrimaryButton } from '../../components/PrimaryButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useAddPhoto, useDeletePhoto, usePhotos } from '../../hooks/useTracking'
import { parseDateKey, toLocalDateKey } from '../../lib/date'
import { PhotoImage } from './PhotoImage'
import { photoToBase64Jpeg } from './resize'

export function PhotosScreen() {
  const photos = usePhotos()
  const add = useAddPhoto()
  const remove = useDeletePhoto()
  const todayKey = toLocalDateKey()
  const [takenOn, setTakenOn] = useState(todayKey)
  const [file, setFile] = useState<File | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const rows = photos.data ?? []
  const dateOk = !!parseDateKey(takenOn) && takenOn <= todayKey
  const canSubmit = !!file && dateOk

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!file || !dateOk) return
    setError(null)
    setPreparing(true)
    try {
      const image_base64 = await photoToBase64Jpeg(file)
      await add.mutateAsync({ taken_on: takenOn, image_base64 })
      setFile(null)
      if (input.current) input.current.value = ''
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save the photo.')
    } finally {
      setPreparing(false)
    }
  }

  return (
    <div className="screen-stack">
      <ScreenHeader title="Progress photos" subtitle="Same spot, same light, every week or two shows the most." />
      <div className="tracker-grid">
        <Card padding="lg">
          <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="eyebrow" style={{ color: 'var(--text-secondary)' }}>Photo</span>
              <input
                ref={input}
                className="field-input"
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <Field label="Taken on" value={takenOn} onChange={setTakenOn} type="date" max={todayKey} />
            {error && <Banner tone="error">{error}</Banner>}
            <PrimaryButton type="submit" loading={preparing || add.isPending} disabled={!canSubmit}>
              Save photo
            </PrimaryButton>
            <p className="empty-note" style={{ margin: 0 }}>
              Photos are shrunk on your device before upload, which also removes location data. Only your account can see them.
            </p>
          </form>
        </Card>

        <Card padding="lg">
          <SectionHeader title="Your photos" meta={rows.length ? `${rows.length}` : undefined} />
          {photos.isLoading && <p className="empty-note">Loading…</p>}
          {photos.isError && <Banner tone="error">Photos could not be loaded.</Banner>}
          {!photos.isLoading && !photos.isError && rows.length === 0 && (
            <p className="empty-note">No photos yet.</p>
          )}
          <ul className="photo-grid">
            {rows.map((row) => {
              const date = formatDay(row.taken_on)
              return (
                <li key={row.id}>
                  <PhotoImage id={row.id} alt={`Progress photo from ${date}`} />
                  <div className="photo-caption">
                    <span>{date}</span>
                    <IconButton
                      icon="trash"
                      tone="danger"
                      label={`Delete photo from ${date}`}
                      onClick={() => {
                        if (window.confirm(`Delete the photo from ${date}? This can't be undone.`)) remove.mutate(row.id)
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}

export function formatDay(day: string): string {
  return (parseDateKey(day) ?? new Date()).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}
