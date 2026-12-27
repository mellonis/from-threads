/**
 * Pixel sources for the solver: a live video frame or a photo file, both
 * reduced to an RGBA buffer of at most `maxSide` pixels on the long side.
 *
 * R15: both take an optional square crop — the area the artwork is generated
 * from — and draw it 1:1 into a square output, so the picture is never
 * stretched. Positions are in the source's own pixel space: video pixels for a
 * frame, the decoded (≤ maxSide) image's pixels for a photo.
 *
 * The canvas is created inside the functions, never at module top level, so
 * importing this module in a node test run is harmless.
 */

export interface RgbaImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A square crop area, in the source's own pixels. */
export interface CropRect {
  x: number;
  y: number;
  size: number;
}

/** Long side of the working image, in pixels. */
const DEFAULT_MAX_SIDE = 1024;

/** Smallest crop side `clampCrop` allows (a square smaller than this is unusable). */
const MIN_CROP_SIZE = 32;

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

/**
 * The default crop: the largest square that fits the frame, centred.
 * Pure — the camera and the photo rings start here.
 */
export function centreCrop(frameW: number, frameH: number): CropRect {
  const size = Math.max(0, Math.min(frameW, frameH));
  return { x: (frameW - size) / 2, y: (frameH - size) / 2, size };
}

/**
 * Keep a crop square inside a `frameW × frameH` frame: the size between
 * `minSize` and the frame's short side, then x and y inside the frame.
 * Pure.
 */
export function clampCrop(crop: CropRect, frameW: number, frameH: number, minSize: number = MIN_CROP_SIZE): CropRect {
  const maxSize = Math.min(frameW, frameH);
  const min = Math.min(minSize, maxSize);
  const size = Math.min(Math.max(crop.size, min), maxSize);
  const x = Math.min(Math.max(crop.x, 0), frameW - size);
  const y = Math.min(Math.max(crop.y, 0), frameH - size);
  return { x, y, size };
}

/**
 * Draw a square `crop` of `source` into a fresh `out × out` canvas (out = the
 * crop side, capped at maxSide) and read the pixels back. Source square =
 * destination square: no deformation. `mirror` flips about the crop's own centre.
 */
function readCrop(source: CanvasImageSource, crop: CropRect, mirror: boolean, maxSide: number): RgbaImage {
  const out = Math.max(1, Math.round(Math.min(maxSide, crop.size)));
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context is unavailable');
  if (mirror) {
    ctx.translate(out, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, crop.x, crop.y, crop.size, crop.size, 0, 0, out, out);
  const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, out, out).data);
  return { rgba, width: out, height: out };
}

/**
 * Grab the current video frame. `mirror` flips the crop horizontally, for a
 * front camera whose preview is shown mirrored. Without `crop` the largest
 * centred square is used (R15); the result is always square.
 */
export function captureFrame(
  video: HTMLVideoElement,
  mirror: boolean,
  maxSide: number = DEFAULT_MAX_SIDE,
  crop?: CropRect,
): RgbaImage {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error('The video has no frame yet');
  const area = crop ? clampCrop(crop, vw, vh) : centreCrop(vw, vh);
  return readCrop(video, area, mirror, maxSide);
}

/**
 * The size a photo file decodes to: its natural aspect, at most `maxSide` on
 * the long side. That is the pixel space a photo's crop is measured in.
 */
export async function decodeSize(
  file: Blob,
  maxSide: number = DEFAULT_MAX_SIDE,
): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return scaledSize(bitmap.width, bitmap.height, maxSide);
  } finally {
    bitmap.close();
  }
}

/**
 * Decode an image file (EXIF orientation honoured) to its natural aspect, at
 * most `maxSide` on the long side, then read the square `crop` of that decoded
 * image 1:1 (crop coordinates are in the decoded image's pixels). Never
 * mirrored. Without `crop` the largest centred square is used.
 */
export async function decodeFile(file: Blob, maxSide: number = DEFAULT_MAX_SIDE, crop?: CropRect): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height, maxSide);
    const decoded = document.createElement('canvas');
    decoded.width = width;
    decoded.height = height;
    const ctx = decoded.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context is unavailable');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const area = crop ? clampCrop(crop, width, height, 1) : centreCrop(width, height);
    return readCrop(decoded, area, false, maxSide);
  } finally {
    bitmap.close();
  }
}
