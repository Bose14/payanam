/// <reference lib="webworker" />
import { drawPip, PIP_H, PIP_W, type PipState } from './glancePipDraw';

// Draws the floating window's picture four times a second. A worker is not slowed down when the
// page goes to the background, which is exactly when the window matters.
let state: PipState | null = null;
let started = false;

self.onmessage = (e: MessageEvent<{ canvas?: OffscreenCanvas; state?: PipState }>) => {
  if (e.data.state) state = e.data.state;
  const canvas = e.data.canvas;
  if (canvas && !started) {
    started = true;
    canvas.width = PIP_W;
    canvas.height = PIP_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    setInterval(() => { if (state) drawPip(ctx, state, Date.now()); }, 250);
  }
};
