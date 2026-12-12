import multer from 'multer';
import { config } from '../config/index.js';

export function createUpload(fileSize) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize },
    defParamCharset: 'utf8',
  });
}

export const upload = createUpload(10 * 1024 * 1024);
export const voucherUpload = createUpload(8 * 1024 * 1024);

export function publicUploadPath(objectKey) {
  const prefix = config.publicPathPrefix || '';
  const encodedKey = String(objectKey)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${prefix}/uploads/${encodedKey}`;
}
