/**
 * Pixel sources for the solver: a live video frame or a photo file, both
 * reduced to an RGBA buffer of at most `maxSide` pixels on the long side.
 *
 * The canvas is created inside the functions, never at module top level, so
 * importing this module in a node test run is harmless.
 */

export interface RgbaImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Long side of the working image, in pixels. */
const DEFAULT_MAX_SIDE = 1024;

/** Downscale factor: never upscale, never zero. */
function scaleFactor(w: number, h: number, maxSide: number): number {
  return Math.min(1, maxSide / Math.max(w, h));
}

/** Target size for a `w × h` source: max side ≤ maxSide, at least 1×1. */
function scaledSize(w: number, h: number, maxSide: number): { width: number; height: number } {
  const k = scaleFactor(w, h, maxSide);
  return {
    width: Math.max(1, Math.round(w * k)),
    height: Math.max(1, Math.round(h * k)),
  };
}

/** Draw a source into a fresh canvas at the downscaled size and read the pixels back. */
function readPixels(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  mirror: boolean,
  maxSide: number,
): RgbaImage {
  const { width, height } = scaledSize(sw, sh, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context is unavailable');
  if (mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, width, height);
  const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data);
  return { rgba, width, height };
}

/**
 * Grab the current video frame. `mirror` flips it horizontally, for a front
 * camera whose preview is shown mirrored.
 */
export function captureFrame(
  video: HTMLVideoElement,
  mirror: boolean,
  maxSide: number = DEFAULT_MAX_SIDE,
): RgbaImage {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error('The video has no frame yet');
  return readPixels(video, vw, vh, mirror, maxSide);
}

/**
 * Decode an image file (EXIF orientation honoured) and read its pixels at the
 * downscaled size. Never mirrored.
 */
export async function decodeFile(file: Blob, maxSide: number = DEFAULT_MAX_SIDE): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return readPixels(bitmap, bitmap.width, bitmap.height, false, maxSide);
  } finally {
    bitmap.close();
  }
}
