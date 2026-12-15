export const MAX_IMAGE_FILE_BYTES = 1.5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

const DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      reject(new Error('Format image non supporté (PNG, JPEG, WEBP, GIF uniquement).'));
      return;
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      reject(new Error('L’image dépasse la limite de 1.5 Mo.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });
}

export function sanitizeImageUri(raw?: string | null): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2_200_000) {
    throw {
      code: 'INVALID_IMAGE_URL',
      message: 'Image trop volumineuse (limite 1.5 Mo).',
      status: 400,
    };
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed;
  }
  throw {
    code: 'INVALID_IMAGE_URL',
    message: 'Format ou URL image non autorisé (PNG, JPG, WEBP, GIF ou URL HTTP/HTTPS uniquement).',
    status: 400,
  };
}
