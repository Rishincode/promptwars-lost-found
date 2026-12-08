import { json } from 'express';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { maxPhotoBytes } from '../domain/contracts.js';

const jsonReport = json({ limit: '6mb', inflate: false });
const multipartReport = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxPhotoBytes + 1,
    fieldSize: 12 * 1024,
    files: 1,
    fields: 1,
    parts: 3,
  },
}).single('photo');

function readMetadata(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      !Object.hasOwn(parsed, 'photo')
    )
      return parsed as Record<string, unknown>;
  } catch {
    // Return a validation error without echoing submitted data.
  }
}

export const readReportUpload: RequestHandler = (request, response, next) => {
  if (request.is('application/json')) {
    jsonReport(request, response, next);
    return;
  }
  const encoding = request.get('content-encoding') ?? 'identity';
  if (
    !request.is('multipart/form-data') ||
    encoding.toLowerCase() !== 'identity'
  ) {
    response
      .status(415)
      .json({ error: 'Use JSON or an uncompressed form upload.' });
    return;
  }

  multipartReport(request, response, (failure: unknown) => {
    if (
      failure instanceof multer.MulterError &&
      failure.code === 'LIMIT_FILE_SIZE'
    ) {
      response.status(413).json({ error: 'Choose a photo up to 4 MB.' });
      return;
    }
    const metadata = readMetadata(request.body?.report);
    if (failure || !metadata) {
      response
        .status(400)
        .json({ error: 'The report upload could not be read.' });
      return;
    }
    const photo = request.file;
    if (photo && photo.size > maxPhotoBytes) {
      response.status(413).json({ error: 'Choose a photo up to 4 MB.' });
      return;
    }
    request.body = photo
      ? {
          ...metadata,
          photo: {
            mimeType: photo.mimetype,
            data: photo.buffer.toString('base64'),
          },
        }
      : metadata;
    next();
  });
};
