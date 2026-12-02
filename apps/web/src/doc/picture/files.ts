import type { DocObject } from '@usual-office/core';

import { base64, IMAGE_MIME } from '../../image.ts';

export type Picture = Extract<DocObject, { kind: 'picture' }>;

const FORMATS = ['png', 'jpeg', 'gif', 'webp', 'svg'] as const;
const ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.svg';
const MAX_BYTES = 4 * 1024 * 1024;

export const isPictureMime = (type: string) =>
  FORMATS.some((format) => IMAGE_MIME[format] === type);

function formatOf(file: File) {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  return (
    FORMATS.find((format) => IMAGE_MIME[format] === file.type) ??
    FORMATS.find((format) => format === (extension === 'jpg' ? 'jpeg' : extension))
  );
}

export function pictureFiles(data: DataTransfer): File[] {
  return [...data.files].filter((file) => formatOf(file) !== undefined);
}

/** Image-only HTML can carry embedded pictures even without an image clipboard flavor. */
export function embeddedPictures(html: string): File[] {
  const template = document.createElement('template');
  template.innerHTML = html;
  if (template.content.textContent?.trim()) return [];
  const files: File[] = [];
  for (const image of template.content.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? '';
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(src);
    const type = match?.[1]?.toLowerCase();
    const bytes = match?.[2];
    if (
      type === undefined ||
      !isPictureMime(type) ||
      bytes === undefined ||
      bytes.length > Math.ceil(MAX_BYTES / 3) * 4
    )
      continue;
    try {
      const decoded = Uint8Array.from(atob(bytes), (byte) => byte.charCodeAt(0));
      files.push(new File([decoded], '', { type }));
    } catch {
      // A malformed data URL cannot supply a picture.
    }
  }
  return files;
}

/** Decode as an image, including for SVG, so image scripts and external resources stay inert. */
export async function readPicture(file: File): Promise<Picture> {
  const format = formatOf(file);
  if (format === undefined || file.size > MAX_BYTES) {
    throw new Error(
      'This picture can’t be inserted: choose a PNG, JPEG, GIF, WebP or SVG file up to 4 MB.',
    );
  }
  const image = new Image();
  const url = URL.createObjectURL(new Blob([file], { type: IMAGE_MIME[format] }));
  try {
    image.src = url;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    if (naturalWidth <= 0 || naturalHeight <= 0)
      throw new Error('This picture has no intrinsic size.');
    return {
      kind: 'picture',
      format,
      bytes: base64(new Uint8Array(await file.arrayBuffer())),
      width: (naturalWidth * 72) / 96,
      height: (naturalHeight * 72) / 96,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function choosePicture(onFile: (file: File) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.hidden = true;
  input.setAttribute('aria-label', 'Picture from this device');
  input.addEventListener('change', () => {
    input.remove();
    const file = input.files?.[0];
    if (file !== undefined) onFile(file);
  });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input);
  input.click();
}
