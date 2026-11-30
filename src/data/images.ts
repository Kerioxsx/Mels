// Photo validation + on-device resize. No third-party processing.
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];
export const MAX_BYTES = 15 * 1024 * 1024;

export type ImageCheck = { ok: true } | { ok: false; message: string };

export function validateImageFile(file: { type: string; size: number; name: string }): ImageCheck {
  const type = file.type || guessType(file.name);
  if (!ACCEPTED_TYPES.includes(type)) {
    return { ok: false, message: 'That file type isn’t supported. Try a JPG, PNG, WebP or HEIC photo.' };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, message: `That photo is ${(file.size / 1024 / 1024).toFixed(1)} MB — the limit is 15 MB.` };
  }
  if (file.size === 0) return { ok: false, message: 'That file looks empty. Try another photo.' };
  return { ok: true };
}

function guessType(name: string) {
  const ext = name.toLowerCase().split('.').pop();
  return (
    { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif' } as Record<
      string,
      string
    >
  )[ext ?? ''] ?? '';
}

function loadBitmap(src: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(src);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

function draw(img: HTMLImageElement, maxSide: number, rotation: number, keepAlpha: boolean): Promise<Blob> {
  const swap = rotation % 180 !== 0;
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.round(w0 * k);
  const h = Math.round(h0 * k);
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('encode'))),
      keepAlpha ? 'image/png' : 'image/jpeg',
      0.86,
    ),
  );
}

/** Resize (and optionally rotate) to a full-size copy and a grid thumbnail. */
export async function processPhoto(file: Blob, rotation = 0): Promise<{ full: Blob; thumb: Blob }> {
  let img: HTMLImageElement;
  try {
    img = await loadBitmap(file);
  } catch {
    throw new Error('This browser couldn’t open that photo. If it’s HEIC, try exporting it as JPG first.');
  }
  const keepAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';
  const [full, thumb] = await Promise.all([draw(img, 1400, rotation, keepAlpha), draw(img, 420, rotation, keepAlpha)]);
  return { full, thumb };
}

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

export async function dataUrlToBlob(u: string): Promise<Blob> {
  const res = await fetch(u);
  return res.blob();
}
