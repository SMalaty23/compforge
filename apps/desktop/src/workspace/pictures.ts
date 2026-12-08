/**
 * A picture Samer gives the Kits screen (picked, dropped or pasted), made ready for the kit
 * library (KITS.md). The library takes a picture of a kit as PNG, JPEG or WebP and a crest or a
 * logo as PNG (dev/kits-data.ts). A file of another kind that the browser can show, a logo as
 * SVG or WebP or a photo as AVIF or GIF, is drawn by the browser and saved as a PNG: at most
 * 2048 pixels on its longer side, and a drawing (SVG) 1024 pixels on its longer side. A picture
 * copied in a browser ("Copy image") is pasted as a PNG already.
 *
 * Nothing is fetched: the file is read from where the browser has it. What is Claude's: that
 * such a file is saved as a PNG, and the two sizes.
 */
import { pictureKind, type LibraryAdd } from './kits.ts';

/** The longer side a drawing (SVG) is drawn at: four times the 256 pixels of a crest's texture. */
export const SVG_EDGE = 1024;
/** The longest side a picture that is drawn again keeps. */
export const MAX_DRAWN_EDGE = 2048;

/** True when a file is an SVG drawing: by its type, its name, or its first letters. */
export function isSvg(file: { type: string; name?: string }, bytes: Uint8Array): boolean {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name ?? '')) return true;
  const start = new TextDecoder().decode(bytes.subarray(0, 1024));
  return /<svg[\s>]/i.test(start) && /^\s*(<\?xml|<!--|<!doctype|<svg)/i.test(start);
}

/** A file of a kind the library does not take, in a few words ("a WebP picture", "an SVG drawing"). */
export function fileWords(file: { type: string; name?: string }, bytes: Uint8Array): string {
  if (isSvg(file, bytes)) return 'an SVG drawing';
  const kind = pictureKind(bytes);
  if (kind === 'jpg') return 'a JPEG picture';
  if (kind === 'webp') return 'a WebP picture';
  const sub = /^image\/([a-z0-9.+-]+)$/i.exec(file.type)?.[1]?.toUpperCase();
  if (sub === undefined) return 'a picture of another kind';
  return `${/^[AEIOU]/.test(sub) ? 'an' : 'a'} ${sub} picture`;
}

/** A file's bytes as the kit library takes them, and what was done to them when the browser drew them again. */
export interface ReadyPicture {
  bytes: Uint8Array;
  converted?: string;
}

/**
 * A file as the kit library takes it: as it is when it is of a kind the library takes for what it
 * is to be; else drawn by the browser and saved as a PNG.
 */
export async function libraryPicture(file: Blob & { name?: string }, kind: LibraryAdd['kind']): Promise<ReadyPicture> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const found = pictureKind(bytes);
  if (found === 'png' || (kind === 'reference' && found !== null)) return { bytes };
  const svg = isSvg(file, bytes);
  const words = fileWords(file, bytes);
  return { bytes: await drawnAsPng(svg ? new Blob([bytes], { type: 'image/svg+xml' }) : file, svg), converted: `It was ${words}, so it was saved as a PNG.` };
}

/** A file as a `data:` address an `<img>` can show, read where the browser has it. */
export function pictureAddress(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The picture could not be read.')));
    reader.onerror = () => reject(new Error('The picture could not be read.'));
    reader.readAsDataURL(file);
  });
}

/** The picture drawn by the browser and saved as a PNG, see-through parts and all. */
async function drawnAsPng(file: Blob, svg: boolean): Promise<Uint8Array> {
  const image = new Image();
  image.src = await pictureAddress(file);
  try {
    await image.decode();
  } catch {
    throw new Error('The browser cannot read this picture. Save it as a PNG or a JPEG first.');
  }
  let [width, height] = [image.naturalWidth, image.naturalHeight];
  if (svg || width === 0 || height === 0) {
    const longer = Math.max(width, height);
    [width, height] = longer === 0 ? [SVG_EDGE, SVG_EDGE] : [(width * SVG_EDGE) / longer, (height * SVG_EDGE) / longer];
  }
  const scale = Math.min(1, MAX_DRAWN_EDGE / Math.max(width, height));
  [width, height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  if (pen === null) throw new Error('The browser could not draw the picture again.');
  pen.drawImage(image, 0, 0, width, height);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (png === null) throw new Error('The browser could not save the picture as a PNG.');
  return new Uint8Array(await png.arrayBuffer());
}

/** The name a logo is given in the library from its file's name, for Samer to change: "adidas_logo.svg" is "adidas logo". */
export function logoName(fileName: string): string {
  return fileName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80)
    .trim();
}

/** True when a logo can be known by this name in the library: up to 80 letters, none a file name cannot hold, not ending in a dot. */
export function isLogoName(name: string): boolean {
  const n = name.trim();
  // eslint-disable-next-line no-control-regex
  return n !== '' && n.length <= 80 && !/[\u0000-\u001f\\/:*?"<>|]/.test(n) && !/\.$/.test(n) && !/^\.{1,2}$/.test(n);
}
