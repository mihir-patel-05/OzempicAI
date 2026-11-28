import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

process.env.DATABASE_URL ??= 'postgres://unused@127.0.0.1:1/unused'
const { decodeJpeg, MAX_PHOTO_BYTES } = await import('./routes/photos.js')

const jpeg = (size: number) => {
  const bytes = Buffer.alloc(size)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return bytes.toString('base64')
}

describe('decodeJpeg', () => {
  it('accepts a JPEG within the size limit', () => {
    assert.equal(decodeJpeg(jpeg(1000)).length, 1000)
  })

  it('refuses anything that is not a JPEG', () => {
    assert.throws(() => decodeJpeg(Buffer.from('<svg onload=alert(1)>').toString('base64')), /JPEG/)
    assert.throws(() => decodeJpeg('not base64!'), /base64/)
    assert.throws(() => decodeJpeg(undefined), /base64/)
  })

  it('refuses a photo over the limit', () => {
    assert.throws(() => decodeJpeg(jpeg(MAX_PHOTO_BYTES + 1)), /too large/)
  })
})
