import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { placeService, type RouteOption } from '../services/api';

type Point = { lat: number; lng: number };

const prefKey = (k: string) => `pz-route-pref:${k}`;
const readPref = (k: string): string | null => { try { return localStorage.getItem(prefKey(k)); } catch { return null; } };
const savePref = (k: string, id: string) => { try { localStorage.setItem(prefKey(k), id); } catch { /* private mode */ } };

/**
 * Fastest, shortest and other roads through `points`. The rider's pick is remembered per trip
 * (`storageKey`) and used again the next time the routes are loaded. Nothing is fetched until
 * there are two points, and the same points are never fetched twice in a row.
 */
export function useRouteOptions(points: Point[] | null, storageKey: string) {
  const [options, setOptions] = useState<RouteOption[]>([]);
  const [selectedId, setSelectedId] = useState<string>(() => readPref(storageKey) ?? 'fastest');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lastKey = useRef('');

  const key = useMemo(() => (points && points.length >= 2 ? points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|') : ''), [points]);

  useEffect(() => {
    if (!key || !points) { setOptions([]); return; }
    if (key === lastKey.current && attempt === 0) return;
    lastKey.current = key;
    let live = true;
    setLoading(true);
    setFailed(false);
    placeService.routes(points)
      .then((r) => { if (live) { setOptions(r); setFailed(r.length === 0); } })
      .catch(() => { if (live) { setOptions([]); setFailed(true); lastKey.current = ''; } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // Only `key` matters: `points` changes identity on every render.
  }, [key, attempt]);

  const selected = useMemo(() => options.find((o) => o.id === selectedId) ?? options[0] ?? null, [options, selectedId]);
  const select = useCallback((id: string) => { setSelectedId(id); savePref(storageKey, id); }, [storageKey]);
  const retry = useCallback(() => { lastKey.current = ''; setAttempt((n) => n + 1); }, []);

  return { options, selected, select, loading, failed, retry };
}
