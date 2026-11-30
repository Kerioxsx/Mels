import type { AppData } from '../domain/types';
import { blobToDataUrl, dataUrlToBlob } from './images';
import { allImages, putImage } from './storage';

export interface Backup {
  app: 'closet-exe';
  exportedAt: string;
  data: AppData;
  images: { id: string; full: string; thumb: string }[];
}

export async function buildBackup(data: AppData): Promise<Backup> {
  let images: Backup['images'] = [];
  try {
    const used = new Set(data.items.map((i) => i.imageId).filter(Boolean));
    const stored = (await allImages()).filter((i) => used.has(i.id));
    images = await Promise.all(
      stored.map(async (i) => ({ id: i.id, full: await blobToDataUrl(i.full), thumb: await blobToDataUrl(i.thumb) })),
    );
  } catch {
    /* no image store — export data only */
  }
  return { app: 'closet-exe', exportedAt: new Date().toISOString(), data: { ...data, draft: undefined }, images };
}

export function downloadJson(obj: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Validates shape before anything is replaced. Throws a friendly message. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t valid JSON.');
  }
  const b = raw as Partial<Backup>;
  if (!b || b.app !== 'closet-exe' || !b.data || b.data.version !== 1) {
    throw new Error('That doesn’t look like a CLOSET.EXE backup.');
  }
  const d = b.data;
  if (!Array.isArray(d.items) || !Array.isArray(d.outfits) || !Array.isArray(d.plans) || typeof d.prefs !== 'object') {
    throw new Error('The backup is missing closet data.');
  }
  for (const i of d.items) {
    if (typeof i.id !== 'string' || typeof i.name !== 'string' || typeof i.category !== 'string') {
      throw new Error('The backup has an item without a name or category.');
    }
  }
  return { app: 'closet-exe', exportedAt: String(b.exportedAt ?? ''), data: d, images: Array.isArray(b.images) ? b.images : [] };
}

export async function restoreImages(b: Backup) {
  for (const img of b.images) {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(img.full) || !/^data:image\//.test(img.thumb)) continue;
    await putImage({ id: img.id, full: await dataUrlToBlob(img.full), thumb: await dataUrlToBlob(img.thumb) });
  }
}
