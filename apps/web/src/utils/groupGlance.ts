/**
 * The group status riders can read in one glance, and the one line each rider needs.
 * Quiet by default: green means nothing needs attention. Only an SOS, a lost signal or a rider
 * who has fallen too far behind changes the colour.
 */
export type GlanceLevel = 'ok' | 'warn' | 'alert';
export type GlanceRole = 'front' | 'middle' | 'back' | 'solo' | 'unknown';

export interface GlanceRider {
  userId: string;
  name: string;
  isMe: boolean;
  isCaptain?: boolean;
  /** Metres travelled along the planned route. Null when there is no route or no position yet. */
  alongM: number | null;
  /** No recent position (stale or never seen). */
  offline: boolean;
  /** For example "6 min ago", shown with an offline rider. */
  ageLabel?: string;
  quickStatus?: string;
}

export interface Glance {
  level: GlanceLevel;
  role: GlanceRole;
  /** The line to show, for example "Last rider 1.5 km back". */
  headline: string;
  /** A little more, for the expanded view. */
  detail: string;
  /** What to say aloud when the rider asks. */
  spoken: string;
  /** Does this rider need a buzz or a sound? SOS reaches everyone; a gap only the leader and the last rider. */
  interrupt: boolean;
}

export const DEFAULT_GAP_M = 3000;

export function formatGap(m: number): string {
  if (m < 1000) return `${Math.max(50, Math.round(m / 50) * 50)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

const first = (name: string) => (name.trim().split(/\s+/)[0] || 'Rider');

export function computeGlance(riders: GlanceRider[], opts: { gapM?: number } = {}): Glance {
  const gapM = opts.gapM ?? DEFAULT_GAP_M;
  const me = riders.find((r) => r.isMe);
  const others = riders.filter((r) => !r.isMe);

  const make = (level: GlanceLevel, role: GlanceRole, headline: string, detail: string, interrupt: boolean, spoken?: string): Glance =>
    ({ level, role, headline, detail, interrupt, spoken: spoken ?? `${headline}. ${detail}`.replace(/\.\s*\./g, '.') });

  // 1. An SOS is for everyone, always, whoever sent it.
  const sos = riders.find((r) => r.quickStatus?.toUpperCase().includes('SOS'));
  if (sos) {
    return sos.isMe
      ? make('alert', 'unknown', 'SOS sent', 'Your group has your location', true, 'S O S sent. Your group has your location.')
      : make('alert', 'unknown', `SOS from ${first(sos.name)}`, 'Open the app to see where', true, `S O S from ${first(sos.name)}. Open the app to see where.`);
  }

  if (!me || others.length === 0) return make('ok', 'solo', 'Only you here', 'Waiting for riders to join', false);

  // 2. Where am I in the line?
  const placed = riders.filter((r) => r.alongM != null && !r.offline).sort((a, b) => (b.alongM as number) - (a.alongM as number));
  const myIdx = placed.findIndex((r) => r.isMe);
  const role: GlanceRole = myIdx === -1 || placed.length < 2 ? 'unknown' : myIdx === 0 ? 'front' : myIdx === placed.length - 1 ? 'back' : 'middle';
  // Gaps are for the leader and the rider at the back to act on; others are not buzzed for them.
  const isLeaderOrLast = !!me.isCaptain || role === 'front' || role === 'back';

  // 3. A rider with no signal.
  const lost = others.filter((r) => r.offline);
  if (lost.length > 0) {
    const names = lost.slice(0, 2).map((r) => first(r.name)).join(' and ');
    const more = lost.length > 2 ? ` and ${lost.length - 2} more` : '';
    return make('warn', role, `${names}${more} offline`, lost[0].ageLabel ? `Last seen ${lost[0].ageLabel}` : 'No recent position', true);
  }

  if (placed.length < 2) return make('ok', role, `${others.length + 1} riders`, 'All live', false, `${others.length + 1} riders. All live.`);

  // 4. Gaps between neighbours along the route.
  let worst = { gap: 0, at: 0 };
  for (let i = 0; i < placed.length - 1; i++) {
    const gap = (placed[i].alongM as number) - (placed[i + 1].alongM as number);
    if (gap > worst.gap) worst = { gap, at: i };
  }
  const level: GlanceLevel = worst.gap >= gapM * 2 ? 'alert' : worst.gap >= gapM ? 'warn' : 'ok';
  const leader = placed[0];
  const last = placed[placed.length - 1];

  if (level === 'ok') {
    const spread = (leader.alongM as number) - (last.alongM as number);
    if (role === 'front') return make('ok', role, 'Group together', `Last rider ${formatGap(spread)} back`, false, `Everyone is together. Last rider ${formatGap(spread)} back.`);
    if (role === 'back') return make('ok', role, 'Group together', `Leader ${formatGap(spread)} ahead`, false, `Everyone is together. Leader ${formatGap(spread)} ahead.`);
    return make('ok', role, 'Group together', `${placed.length} riders within ${formatGap(Math.max(spread, 50))}`, false, 'Everyone is together.');
  }

  // Someone has fallen behind. Say it from this rider's side of the gap.
  const ahead = placed.slice(0, worst.at + 1);
  const behind = placed.slice(worst.at + 1);
  const gapText = formatGap(worst.gap);
  const iAmAhead = ahead.some((r) => r.isMe);
  const headline = role === 'front' && behind.length === 1 && iAmAhead
    ? `${first(behind[0].name)} is ${gapText} back`
    : iAmAhead
      ? `${behind.length} ${behind.length === 1 ? 'rider' : 'riders'} ${gapText} behind`
      : role === 'back' && ahead.length === 1
        ? `${first(ahead[0].name)} is ${gapText} ahead`
        : `${ahead.length} ${ahead.length === 1 ? 'rider' : 'riders'} ${gapText} ahead`;
  const detail = iAmAhead
    ? `Behind: ${behind.slice(0, 2).map((r) => first(r.name)).join(', ')}${behind.length > 2 ? '…' : ''}`
    : `Ahead: ${ahead.slice(0, 2).map((r) => first(r.name)).join(', ')}${ahead.length > 2 ? '…' : ''}`;
  return make(level, role, headline, detail, isLeaderOrLast);
}
