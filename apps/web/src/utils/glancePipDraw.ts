/**
 * What the floating window looks like when it is a video (Android Chrome, Safari). Drawn on a
 * canvas by a background worker so it keeps updating while another app, like Google Maps, is in front.
 */
export interface PipRiderDot { name: string; color: string; offline: boolean; isMe: boolean }
export interface PipState {
  level: 'ok' | 'warn' | 'alert';
  headline: string;
  detail: string;
  riders: PipRiderDot[];
  /** For example "Salem · 18 km". */
  next: string | null;
  title: string;
  /** When this data last changed (ms since 1970). Shown as "updated 3 s ago", so a frozen window is obvious. */
  at: number;
}

export const PIP_W = 640;
export const PIP_H = 360;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const LEVEL_COLOR = { ok: '#22c55e', warn: '#f59e0b', alert: '#ef4444' } as const;
const BG = { ok: '#0f141a', warn: '#1a1608', alert: '#2a1013' } as const;

function wrap(ctx: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s*\S*$/, '')}…`;
    return kept;
  }
  return lines;
}

export function drawPip(ctx: Ctx, s: PipState, now: number): void {
  const c = LEVEL_COLOR[s.level];
  ctx.clearRect(0, 0, PIP_W, PIP_H);
  ctx.fillStyle = BG[s.level];
  ctx.fillRect(0, 0, PIP_W, PIP_H);
  // Frame in the status colour.
  ctx.strokeStyle = c;
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, PIP_W - 12, PIP_H - 12);

  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.textAlign = 'left';
  ctx.fillText(s.title.slice(0, 28), 36, 56);

  // Live indicator: the dot blinks and the age grows, so a stuck picture shows.
  const age = Math.max(0, Math.round((now - s.at) / 1000));
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(age < 2 ? 'live' : age < 60 ? `updated ${age}s ago` : `updated ${Math.round(age / 60)} min ago`, PIP_W - 36, 56);
  if (Math.floor(now / 600) % 2 === 0) {
    ctx.fillStyle = age < 30 ? '#22c55e' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(PIP_W - 36 - ctx.measureText(age < 2 ? 'live' : age < 60 ? `updated ${age}s ago` : `updated ${Math.round(age / 60)} min ago`).width - 18, 49, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // The one line that matters.
  ctx.textAlign = 'left';
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(52, 122, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  // Big when it fits on one line; smaller (two lines) when it does not.
  let size = 50;
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  let head = wrap(ctx, s.headline, PIP_W - 130, 2);
  if (head.length > 1) { size = 38; ctx.font = `800 ${size}px system-ui, sans-serif`; head = wrap(ctx, s.headline, PIP_W - 130, 2); }
  const lh = size + 6;
  head.forEach((l, i) => ctx.fillText(l, 84, 136 + i * lh));
  const detailY = 136 + (head.length - 1) * lh + 42;
  ctx.font = '500 28px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  wrap(ctx, s.detail, PIP_W - 72, 1).forEach((l) => ctx.fillText(l, 36, detailY));

  // Riders: one dot each, red ring when there is no signal.
  const maxDots = 9;
  s.riders.slice(0, maxDots).forEach((r, i) => {
    const x = 56 + i * 50;
    ctx.beginPath();
    ctx.arc(x, PIP_H - 52, 20, 0, Math.PI * 2);
    ctx.fillStyle = r.offline ? '#3a3f47' : r.color;
    ctx.fill();
    ctx.lineWidth = r.isMe ? 4 : 3;
    ctx.strokeStyle = r.offline ? '#ef4444' : r.isMe ? '#ffffff' : 'rgba(255,255,255,0.35)';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((r.name[0] || '?').toUpperCase(), x, PIP_H - 45);
  });
  if (s.riders.length > maxDots) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.fillText(`+${s.riders.length - maxDots}`, 56 + maxDots * 50 - 14, PIP_H - 44);
  }
  if (s.next) {
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(`Next: ${s.next}`.slice(0, 30), PIP_W - 36, PIP_H - 44);
  }
}
