import { drawPip, PIP_H, PIP_W, type PipState } from '../utils/glancePipDraw';

/** A floating video window of the group status. Returns what is needed to update and close it. */
export interface VideoPip { update: (s: PipState) => void; close: () => void }

interface WebkitVideo extends HTMLVideoElement {
  webkitSupportsPresentationMode?: (m: string) => boolean;
  webkitSetPresentationMode?: (m: string) => void;
}

export const supportsDocumentPip = (): boolean => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

export function supportsVideoPip(): boolean {
  if (typeof document === 'undefined') return false;
  if ('pictureInPictureEnabled' in document && document.pictureInPictureEnabled) return true;
  const v = document.createElement('video') as WebkitVideo;
  return typeof v.webkitSetPresentationMode === 'function';
}

/**
 * Draws the status into a video and floats it. The drawing happens in a worker where the browser
 * allows it, so the picture keeps updating with another app in front; otherwise on a timer.
 */
export async function openVideoPip(initial: PipState, onClosed: () => void): Promise<VideoPip> {
  const canvas = document.createElement('canvas');
  canvas.width = PIP_W;
  canvas.height = PIP_H;

  let worker: Worker | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let current = initial;

  if (typeof canvas.transferControlToOffscreen === 'function' && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('../utils/glancePip.worker.ts', import.meta.url), { type: 'module' });
      const off = canvas.transferControlToOffscreen();
      worker.postMessage({ canvas: off, state: initial }, [off]);
    } catch { worker = null; }
  }
  if (!worker) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas');
    drawPip(ctx, initial, Date.now());
    timer = setInterval(() => drawPip(ctx, current, Date.now()), 500);
  }

  const video = document.createElement('video') as WebkitVideo;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.srcObject = canvas.captureStream(4);
  // Kept in the page but out of sight: some browsers will not float a video that is not in the page.
  Object.assign(video.style, { position: 'fixed', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none', left: '0', bottom: '0' });
  document.body.appendChild(video);
  await video.play();

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (timer) clearInterval(timer);
    worker?.terminate();
    video.pause();
    video.srcObject = null;
    video.remove();
    onClosed();
  };

  if (typeof video.requestPictureInPicture === 'function' && 'pictureInPictureEnabled' in document) {
    await video.requestPictureInPicture();
    video.addEventListener('leavepictureinpicture', cleanup, { once: true });
  } else if (typeof video.webkitSetPresentationMode === 'function') {
    video.webkitSetPresentationMode('picture-in-picture');
    video.addEventListener('webkitpresentationmodechanged', () => {
      if ((video as unknown as { webkitPresentationMode?: string }).webkitPresentationMode !== 'picture-in-picture') cleanup();
    });
  } else {
    cleanup();
    throw new Error('Picture-in-picture is not available');
  }

  try {
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Payanam group status', artist: initial.title });
  } catch { /* not supported */ }

  return {
    update: (s) => { current = s; worker?.postMessage({ state: s }); },
    close: () => {
      if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
      cleanup();
    },
  };
}
