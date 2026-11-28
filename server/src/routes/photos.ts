import { Hono } from 'hono'
import type { AppEnv } from '../auth.js'
import { withUser } from '../db.js'
import { HttpError, readJson, requireUuid } from '../http.js'

/** Largest stored photo. The browser shrinks photos to fit before uploading. */
export const MAX_PHOTO_BYTES = 180_000
/** Photos one account may keep, so photo storage stays bounded. */
export const MAX_PHOTOS = 200

const DATE = /^\d{4}-\d{2}-\d{2}$/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

/** The bytes of a base64 JPEG, or an error the client can show. */
export function decodeJpeg(value: unknown): Buffer {
  if (typeof value !== 'string' || value.length === 0 || !BASE64.test(value)) {
    throw new HttpError(400, 'image must be a base64 JPEG')
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(400, 'That photo is too large.')
  // JPEG files start FF D8 FF. Anything else is refused rather than stored and served back.
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new HttpError(400, 'image must be a JPEG')
  }
  return bytes
}

export const photoRoutes = new Hono<AppEnv>()

/** Dates only; each image is fetched on its own so the list stays small. */
photoRoutes.get('/progress-photos', async (c) => {
  const userId = c.get('user').id
  const rows = await withUser(userId, async (db) => {
    const result = await db.query(
      `select id, taken_on, created_at from public.progress_photos
        where user_id = $1 order by taken_on desc, created_at desc limit $2`,
      [userId, MAX_PHOTOS],
    )
    return result.rows
  })
  return c.json(rows)
})

photoRoutes.get('/progress-photos/:id/image', async (c) => {
  const userId = c.get('user').id
  const id = requireUuid(c.req.param('id'))
  const image = await withUser(userId, async (db) => {
    const result = await db.query<{ image: Buffer }>(
      'select image from public.progress_photos where id = $1 and user_id = $2',
      [id, userId],
    )
    return result.rows[0]?.image
  })
  if (!image) throw new HttpError(404, 'Not found')
  return c.body(new Uint8Array(image), 200, {
    'Content-Type': 'image/jpeg',
    // A photo never changes once saved, but it is private to this account.
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  })
})

photoRoutes.post('/progress-photos', async (c) => {
  const userId = c.get('user').id
  const body = await readJson(c)
  const takenOn = body.taken_on
  if (typeof takenOn !== 'string' || !DATE.test(takenOn) || Number.isNaN(Date.parse(takenOn))) {
    throw new HttpError(400, 'taken_on must be a date (YYYY-MM-DD)')
  }
  const image = decodeJpeg(body.image_base64)

  const row = await withUser(userId, async (db) => {
    const count = await db.query<{ n: number }>(
      'select count(*)::int as n from public.progress_photos where user_id = $1',
      [userId],
    )
    if ((count.rows[0]?.n ?? 0) >= MAX_PHOTOS) {
      throw new HttpError(400, `You can keep up to ${MAX_PHOTOS} photos. Delete one to add another.`)
    }
    const result = await db.query(
      `insert into public.progress_photos (user_id, taken_on, image)
       values ($1, $2, $3) returning id, taken_on, created_at`,
      [userId, takenOn, image],
    )
    return result.rows[0]
  })
  return c.json(row, 201)
})

photoRoutes.delete('/progress-photos/:id', async (c) => {
  const userId = c.get('user').id
  const id = requireUuid(c.req.param('id'))
  await withUser(userId, (db) =>
    db.query('delete from public.progress_photos where id = $1 and user_id = $2', [id, userId]),
  )
  return c.body(null, 204)
})
