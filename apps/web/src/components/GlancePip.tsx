import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { openVideoPip, supportsDocumentPip, supportsVideoPip, type VideoPip } from '../lib/glancePip';
import type { PipState } from '../utils/glancePipDraw';

const COLOR = { ok: '#22c55e', warn: '#f59e0b', alert: '#ef4444' } as const;
const QUICK = ['Need fuel', 'Need a break', 'Behind wait', 'All good'];

interface DocPipWindow { documentPictureInPicture: { requestWindow: (o?: { width?: number; height?: number }) => Promise<Window> } }

interface Props {
  state: PipState;
  onQuick: (label: string) => void;
  onSOS: () => void;
}

/**
 * Floating window with the group status, over other apps.
 * Desktop Chrome: a real small window with buttons (like Google Meet's). Android Chrome and Safari:
 * a floating picture of the same status, redrawn by a worker so it stays live.
 */
export default function GlancePip({ state, onQuick, onSOS }: Props) {
  const [active, setActive] = useState<'off' | 'window' | 'video'>('off');
  const [error, setError] = useState('');
  const [docWin, setDocWin] = useState<Window | null>(null);
  const videoRef = useRef<VideoPip | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const supported = supportsDocumentPip() || supportsVideoPip();

  useEffect(() => { videoRef.current?.update(state); }, [state]);
  useEffect(() => () => { videoRef.current?.close(); docWin?.close(); }, [docWin]);

  const close = useCallback(() => {
    videoRef.current?.close();
    videoRef.current = null;
    docWin?.close();
    setDocWin(null);
    setActive('off');
  }, [docWin]);

  const open = useCallback(async () => {
    setError('');
    try {
      if (supportsDocumentPip()) {
        const win = await (window as unknown as DocPipWindow).documentPictureInPicture.requestWindow({ width: 340, height: 300 });
        win.document.body.style.cssText = 'margin:0;background:#0f141a;color:#fff;font-family:system-ui,sans-serif';
        win.addEventListener('pagehide', () => { setDocWin(null); setActive('off'); });
        setDocWin(win);
        setActive('window');
        return;
      }
      videoRef.current = await openVideoPip(stateRef.current, () => { videoRef.current = null; setActive('off'); });
      setActive('video');
    } catch {
      setError('Could not open the floating window on this device');
      setActive('off');
    }
  }, []);

  if (!supported) return null;
  const on = active !== 'off';
  return (
    <>
      <button type="button" onClick={() => (on ? close() : void open())} aria-pressed={on}
        aria-label={on ? 'Close floating window' : 'Open floating window over other apps'}
        title={error || (on ? 'Close floating window' : 'Floating window over other apps')}
        style={{
          pointerEvents: 'auto', width: 38, height: 38, borderRadius: 999, cursor: 'pointer', fontSize: 18,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          backgroundColor: 'rgba(27, 30, 35, 0.88)', backdropFilter: 'blur(10px)',
          border: `1px solid ${on ? COLOR[state.level] : 'rgba(255,255,255,0.25)'}`, color: on ? COLOR[state.level] : '#fff',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
        }}>
        <Icon name="eye" />
      </button>
      {docWin && createPortal(<WindowCard state={state} onQuick={onQuick} onSOS={onSOS} />, docWin.document.body)}
    </>
  );
}

/** The small window's content on desktop: status, riders, quick messages and SOS (two taps). */
export function WindowCard({ state, onQuick, onSOS }: Props) {
  const [armed, setArmed] = useState(false);
  const [note, setNote] = useState('');
  const c = COLOR[state.level];
  const say = (m: string) => { setNote(m); setTimeout(() => setNote(''), 2500); };
  return (
    <div style={{ height: '100%', minHeight: 280, boxSizing: 'border-box', padding: 14, border: `5px solid ${c}`, background: state.level === 'alert' ? '#2a1013' : state.level === 'warn' ? '#1a1608' : '#0f141a', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 11, opacity: 0.6, display: 'flex', justifyContent: 'space-between' }}><span>{state.title}</span><span>live</span></div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span style={{ width: 14, height: 14, borderRadius: 99, background: c, marginTop: 8, flexShrink: 0 }} />
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15 }}>{state.headline}</div>
          <div style={{ fontSize: 13, opacity: 0.75, marginTop: 2 }}>{state.detail}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {state.riders.map((r, i) => (
          <span key={i} title={r.name} style={{ width: 26, height: 26, borderRadius: 99, background: r.offline ? '#3a3f47' : r.color, border: `2px solid ${r.offline ? '#ef4444' : r.isMe ? '#fff' : 'rgba(255,255,255,0.35)'}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>{(r.name[0] || '?').toUpperCase()}</span>
        ))}
        {state.next && <span style={{ marginLeft: 'auto', fontSize: 12, opacity: 0.8, alignSelf: 'center' }}>Next: {state.next}</span>}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => { onQuick(q); say(`Sent: ${q}`); }} style={{ padding: '7px 10px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{q}</button>
        ))}
      </div>
      <button type="button" onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); } else { setArmed(false); onSOS(); say('SOS sent to your group'); } }}
        style={{ minHeight: 40, borderRadius: 12, border: '1.5px solid #ef4444', background: armed ? '#ef4444' : 'rgba(239,68,68,0.18)', color: armed ? '#fff' : '#ff6b6b', fontWeight: 900, fontSize: 14, cursor: 'pointer' }}>
        {armed ? 'Tap again to send SOS' : 'SOS'}
      </button>
      {note && <div style={{ fontSize: 12, fontWeight: 700, color: '#22c55e' }}>{note}</div>}
    </div>
  );
}
