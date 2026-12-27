/**
 * Camera access for the live capture view.
 *
 * Nothing here touches the DOM at module top level: `navigator.mediaDevices`
 * and the video element are only used inside `startCamera`, so the module can
 * be imported in a node test run (which unit-tests `defaultMirror`).
 */

export interface CameraHandle {
  video: HTMLVideoElement;
  /** The facing mode the device actually picked, or 'unknown'. */
  facing: string;
  stop(): void;
}

/**
 * Front cameras ('user') show a mirror image by default: a person expects to
 * see themselves as in a mirror. Rear cameras and anything unknown do not.
 */
export function defaultMirror(facing: string | undefined): boolean {
  return facing === 'user';
}

/**
 * Ask for the rear camera (ideal, not exact — a laptop only has a front one),
 * attach the stream to `video`, start playback and report which side it is on.
 *
 * When the permission is refused or no camera exists, the DOMException from
 * `getUserMedia` propagates as-is: the caller shows the message.
 */
export async function startCamera(video: HTMLVideoElement): Promise<CameraHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  video.srcObject = stream;
  video.playsInline = true;
  video.muted = true;
  try {
    await video.play();
  } catch (err) {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
    throw err;
  }
  const track = stream.getVideoTracks()[0];
  const facing = track?.getSettings().facingMode ?? 'unknown';
  return {
    video,
    facing,
    stop() {
      for (const track of stream.getTracks()) track.stop();
    },
  };
}
