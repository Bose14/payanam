import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import type { Glance, GlanceLevel } from '../utils/groupGlance';
import type { GlanceRules } from '../hooks/useGlanceRules';

const COLOR: Record<GlanceLevel, string> = { ok: '#22c55e', warn: '#f59e0b', alert: '#ef4444' };
const QUICK = ['Need fuel', 'Need a break', 'Behind wait', 'All good', 'Lost call me'];

interface Props {
  glance: Glance;
  rules: GlanceRules;
  onRules: (patch: Partial<GlanceRules>) => void;
  /** One tap on a quick message. */
  onQuick: (label: string) => void;
  /** Sends the SOS. Called only after the second tap. */
  onSOS: () => void;
  /** Open the pill from the start, for screenshots. */
  startOpen?: boolean;
}

/**
 * One line that says whether the group is fine. Quiet until something is wrong. Tap to open the
 * quick messages, SOS (two taps, so a bump cannot send it), hear-it-aloud and the group's rules.
 */
export default function GroupGlance({ glance, rules, onRules, onQuick, onSOS, startOpen = false }: Props) {
  const [open, setOpen] = useState(startOpen);
  const [showRules, setShowRules] = useState(false);
  const [armed, setArmed] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBuzz = useRef({ headline: '', at: 0 });
  const color = COLOR[glance.level];

  // The only things that interrupt: a buzz for anything that needs this rider; spoken aloud for red.
  useEffect(() => {
    if (!rules.alerts || !glance.interrupt || glance.level === 'ok') return;
    const now = Date.now();
    if (lastBuzz.current.headline === glance.headline && now - lastBuzz.current.at < 90_000) return;
    lastBuzz.current = { headline: glance.headline, at: now };
    try { navigator.vibrate?.(glance.level === 'alert' ? [300, 120, 300, 120, 300] : [200]); } catch { /* not supported */ }
    if (glance.level === 'alert') speak(glance.spoken);
  }, [glance.headline, glance.level, glance.interrupt, glance.spoken, rules.alerts]);

  useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current); }, []);

  const flash = (msg: string) => { setSent(msg); setTimeout(() => setSent(null), 2500); };

  const pressSOS = () => {
    if (!armed) {
      setArmed(true);
      try { navigator.vibrate?.(60); } catch { /* ignore */ }
      armTimer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (armTimer.current) clearTimeout(armTimer.current);
    setArmed(false);
    onSOS();
    flash('SOS sent to your group');
  };

  return (
    <div style={S.wrap}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Group status: ${glance.headline}. ${glance.detail}`} style={{ ...S.pill, borderColor: glance.level === 'ok' ? 'rgba(255,255,255,0.22)' : color }}>
        <span style={{ ...S.dot, background: color, boxShadow: `0 0 0 4px ${color}33`, animation: glance.level === 'alert' ? 'pzGlancePulse 1s infinite' : undefined }} />
        <span style={S.text}>
          <span style={S.headline}>{glance.headline}</span>
          {!open && <span style={S.detail}>{glance.detail}</span>}
        </span>
        <span style={{ ...S.chev, transform: open ? 'rotate(180deg)' : undefined }}>⌄</span>
      </button>

      {open && (
        <div style={S.panel}>
          <p style={S.panelDetail}>{glance.detail}</p>

          <div style={S.chips}>
            {QUICK.map((q) => (
              <button key={q} type="button" style={S.chip} onClick={() => { onQuick(q); flash(`Sent: ${q}`); }}>{q}</button>
            ))}
          </div>

          <div style={S.row}>
            <button type="button" onClick={pressSOS} aria-label={armed ? 'Tap again to send SOS' : 'SOS'} style={{ ...S.sos, ...(armed ? S.sosArmed : null) }}>
              {armed ? 'Tap again to send SOS' : 'SOS'}
            </button>
            <button type="button" onClick={() => speak(glance.spoken)} aria-label="Hear the group status" style={S.icon}>
              <span aria-hidden>🔊</span>
            </button>
            <button type="button" onClick={() => setShowRules((v) => !v)} aria-label="Group rules" aria-expanded={showRules} style={S.icon}>
              <Icon name="settings" />
            </button>
          </div>

          {sent && <p style={S.sent}>{sent}</p>}

          {showRules && (
            <div style={S.rules}>
              <label style={S.ruleRow}>
                <span>Too far apart</span>
                <strong>{rules.gapKm.toFixed(rules.gapKm % 1 ? 1 : 0)} km</strong>
              </label>
              <input type="range" min={1} max={10} step={0.5} value={rules.gapKm} onChange={(e) => onRules({ gapKm: Number(e.target.value) })} style={{ width: '100%' }} aria-label="Distance that counts as too far apart" />
              <label style={S.ruleRow}>
                <span>Buzz this phone for alerts</span>
                <input type="checkbox" checked={rules.alerts} onChange={(e) => onRules({ alerts: e.target.checked })} />
              </label>
              <p style={S.hint}>SOS always reaches everyone. Gap alerts only buzz the leader and the last rider.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function speak(text: string) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  } catch { /* no speech on this device */ }
}

const S: Record<string, React.CSSProperties> = {
  wrap: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, maxWidth: 'min(100%, 360px)' },
  pill: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 12px', borderRadius: 999, border: '1.5px solid', background: 'rgba(27,30,35,0.9)', backdropFilter: 'blur(10px)', color: '#fff', cursor: 'pointer', textAlign: 'left', boxShadow: '0 2px 10px rgba(0,0,0,0.4)', touchAction: 'manipulation' },
  dot: { width: 12, height: 12, borderRadius: 999, flexShrink: 0 },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 },
  headline: { fontSize: 14, fontWeight: 800, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  detail: { fontSize: 11.5, opacity: 0.75, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  chev: { fontSize: 16, opacity: 0.7, transition: 'transform .15s' },
  panel: { width: '100%', padding: 12, borderRadius: 18, background: 'rgba(27,30,35,0.94)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', gap: 10 },
  panelDetail: { margin: 0, fontSize: 13, opacity: 0.85 },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: { padding: '9px 12px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', touchAction: 'manipulation' },
  row: { display: 'flex', gap: 8, alignItems: 'stretch' },
  sos: { flex: 1, minHeight: 46, borderRadius: 14, border: '1.5px solid #ef4444', background: 'rgba(239,68,68,0.18)', color: '#ff6b6b', fontWeight: 900, fontSize: 15, letterSpacing: 0.5, cursor: 'pointer', touchAction: 'manipulation' },
  sosArmed: { background: '#ef4444', color: '#fff' },
  icon: { width: 46, minHeight: 46, borderRadius: 14, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: 18, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  sent: { margin: 0, fontSize: 12.5, fontWeight: 700, color: '#22c55e' },
  rules: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.15)' },
  ruleRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 },
  hint: { margin: 0, fontSize: 11.5, opacity: 0.65 },
};
