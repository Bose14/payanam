import { useCallback, useState } from 'react';

/** The group's rules for what counts as "too far" and whether this phone should buzz. Kept on this device. */
export interface GlanceRules { gapKm: number; alerts: boolean }
const KEY = 'pz-glance-rules';
const DEFAULTS: GlanceRules = { gapKm: 3, alerts: true };

function read(): GlanceRules {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<GlanceRules> | null;
    return {
      gapKm: typeof v?.gapKm === 'number' && v.gapKm >= 0.5 && v.gapKm <= 20 ? v.gapKm : DEFAULTS.gapKm,
      alerts: typeof v?.alerts === 'boolean' ? v.alerts : DEFAULTS.alerts,
    };
  } catch { return DEFAULTS; }
}

export function useGlanceRules() {
  const [rules, setRules] = useState<GlanceRules>(read);
  const update = useCallback((patch: Partial<GlanceRules>) => {
    setRules((cur) => {
      const next = { ...cur, ...patch };
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);
  return { rules, update };
}
