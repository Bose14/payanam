import type { RouteOption } from '../services/api';
import { formatKm, formatMinutes } from '../utils/format';

interface Props {
  options: RouteOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  /** Tighter cards for use on top of a map. */
  compact?: boolean;
  /** The figures are what is left of the ride, so say so. */
  remaining?: boolean;
}

/** The choices under or over the map: time and distance first, the road names under them. */
export default function RouteOptionsBar({ options, selectedId, onSelect, loading, failed, onRetry, compact, remaining }: Props) {
  if (loading && options.length === 0) return <div style={S.note}>Finding the best roads…</div>;
  if (failed && options.length === 0) {
    return (
      <div style={S.note}>
        Could not load road routes.{' '}
        {onRetry && <button type="button" onClick={onRetry} style={S.link}>Try again</button>}
      </div>
    );
  }
  if (options.length === 0) return null;
  const chosen = options.find((o) => o.id === selectedId) ?? options[0];
  return (
    <div style={{ ...S.row, ...(compact ? { gap: 6 } : null) }} role="radiogroup" aria-label="Route options">
      {options.map((o) => {
        const on = o.id === chosen.id;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(o.id)}
            style={{ ...S.card, ...(compact ? S.cardCompact : null), ...(on ? S.cardOn : null) }}>
            <span style={S.label}>{o.label}</span>
            <span style={S.time}>{formatMinutes(o.durationMin)}</span>
            <span style={S.sub}>
              {formatKm(o.distanceKm)}{remaining && ' left'}
              {o.extraMin > 0 && <span style={S.extra}> · +{formatMinutes(o.extraMin)}</span>}
              {o.extraKm < -0.4 && <span style={S.saves}> · {formatKm(-o.extraKm)} less</span>}
            </span>
            {o.via && !compact && <span style={S.via}>via {o.via}</span>}
          </button>
        );
      })}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  row: { display: 'flex', gap: 8, overflowX: 'auto', padding: '2px 0', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none' },
  card: { flex: '0 0 auto', minWidth: 132, maxWidth: 220, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, padding: '8px 12px', borderRadius: 12, border: '1.5px solid var(--pz-line, #d0d5dd)', background: 'var(--pz-surface, #fff)', color: 'var(--pz-ink, #101828)', cursor: 'pointer', textAlign: 'left', touchAction: 'manipulation' },
  cardCompact: { minWidth: 96, padding: '6px 10px', borderRadius: 10 },
  cardOn: { borderColor: 'var(--pz-accent, #3b82f6)', boxShadow: '0 0 0 1.5px var(--pz-accent, #3b82f6) inset' },
  label: { fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--pz-accent, #3b82f6)' },
  time: { fontSize: 17, fontWeight: 900 },
  sub: { fontSize: 12, fontWeight: 600, opacity: 0.8 },
  extra: { color: '#d93025' },
  saves: { color: '#188038' },
  via: { fontSize: 11, opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' },
  note: { fontSize: 13, opacity: 0.8, padding: '6px 2px' },
  link: { background: 'none', border: 'none', padding: 0, color: 'var(--pz-accent, #3b82f6)', fontWeight: 800, cursor: 'pointer', fontSize: 13 },
};
