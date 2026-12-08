import sharp from 'sharp';
import { maxPhotoBytes } from '../domain/contracts.js';
import type { PhotoType } from '../domain/contracts.js';

const formats: Record<PhotoType, string> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export async function normalizePhoto(photo: {
  mimeType: PhotoType;
  data: string;
}): Promise<Buffer | undefined> {
  const bytes = Buffer.from(photo.data, 'base64');
  if (bytes.length === 0 || bytes.length > maxPhotoBytes) return undefined;

  try {
    const image = sharp(bytes, {
      limitInputPixels: 24_000_000,
      failOn: 'warning',
    });
    const metadata = await image.metadata();
    if (
      metadata.format !== formats[photo.mimeType] ||
      (metadata.pages ?? 1) !== 1
    )
      return undefined;
    return await image
      .rotate()
      .resize({
        width: 1200,
        height: 1200,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return undefined;
  }
}
