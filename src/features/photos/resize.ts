/** The API's limit on a stored photo, with a little headroom. */
export const MAX_PHOTO_BYTES = 170_000

const MAX_SIDES = [1080, 900, 720, 560]
const QUALITIES = [0.82, 0.7, 0.58]

/** The size that fits a width and height inside `maxSide` without enlarging. */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Shrink a picked photo to a JPEG small enough to upload, as base64. Tries
 * smaller sizes and lower quality until it fits. Re-encoding also drops the
 * photo's metadata, including where it was taken.
 */
export async function photoToBase64Jpeg(file: File): Promise<string> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error("That file couldn't be read as a photo.")
  }

  try {
    for (const maxSide of MAX_SIDES) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser cannot prepare photos.')
      context.drawImage(bitmap, 0, 0, width, height)
      for (const quality of QUALITIES) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', quality),
        )
        if (blob && blob.size <= MAX_PHOTO_BYTES) return blobToBase64(blob)
      }
    }
  } finally {
    bitmap.close()
  }
  throw new Error("That photo couldn't be made small enough to save.")
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("That photo couldn't be read."))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(blob)
  })
}
