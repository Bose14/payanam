import { getJson, type LatLng } from './route.service';

/**
 * Route choices like Google Maps shows them: the quickest, the shortest, and other roads worth
 * knowing about. Every leg between two stops is asked for separately (the routing server only
 * offers alternatives for two points), then whole routes are put together from the legs.
 */
export interface RouteStep { type: string; modifier?: string; name: string; distance: number; duration: number }
export interface RouteOption {
  id: string;
  /** "Fastest", "Shortest", "Fastest · shortest" or "Alternative". */
  label: string;
  /** Main roads the route follows, for example "NH44 and Salem Main Road". */
  via: string;
  distanceKm: number;
  durationMin: number;
  /** Extra minutes and km compared with the fastest route (0 for the fastest). */
  extraMin: number;
  extraKm: number;
  /** [lat, lng] pairs, thinned for the screen. */
  coordinates: Array<[number, number]>;
  steps: RouteStep[];
}

interface OsrmStep { maneuver: { type: string; modifier?: string }; name?: string; distance: number; duration: number }
interface OsrmRoute {
  distance: number; duration: number;
  geometry: { coordinates: Array<[number, number]> };
  legs?: Array<{ steps?: OsrmStep[] }>;
}
interface Alt { km: number; min: number; coords: Array<[number, number]>; steps: RouteStep[] }

const MAX_POINTS = 30;
const MAX_COORDS = 1200;
const CONCURRENCY = 4;
const TTL = 10 * 60 * 1000;
const legCache = new Map<string, { at: number; alts: Alt[] }>();

const round = (n: number) => n.toFixed(4);
const legKey = (a: LatLng, b: LatLng) => `${round(a.lat)},${round(a.lng)}>${round(b.lat)},${round(b.lng)}`;

async function fetchLeg(a: LatLng, b: LatLng): Promise<Alt[] | null> {
  const key = legKey(a, b);
  const hit = legCache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.alts;
  const base = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson&steps=true`;
  // Three alternatives where the server allows it; otherwise the plain "one alternative" form.
  const data = (await getJson<{ routes?: OsrmRoute[] }>(`${base}&alternatives=3`, 15000))
    ?? (await getJson<{ routes?: OsrmRoute[] }>(`${base}&alternatives=true`, 15000));
  const alts: Alt[] = (data?.routes ?? [])
    .filter((r) => r?.geometry?.coordinates?.length)
    .map((r) => ({
      km: r.distance / 1000,
      min: r.duration / 60,
      coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
      steps: (r.legs ?? []).flatMap((l) => l.steps ?? []).map((s) => ({
        type: s.maneuver.type, modifier: s.maneuver.modifier, name: s.name ?? '', distance: s.distance, duration: s.duration,
      })),
    }));
  if (alts.length === 0) return null;
  if (legCache.size > 400) legCache.clear();
  legCache.set(key, { at: Date.now(), alts });
  return alts;
}

/** Runs `fn` over `items`, a few at a time, keeping the order of the results. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

function thin(coords: Array<[number, number]>, max = MAX_COORDS): Array<[number, number]> {
  if (coords.length <= max) return coords;
  const stride = coords.length / max;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < max; i++) out.push(coords[Math.floor(i * stride)]);
  out.push(coords[coords.length - 1]);
  return out;
}

/** The roads that carry most of the distance. */
function viaOf(steps: RouteStep[]): string {
  const by = new Map<string, number>();
  for (const s of steps) {
    const name = s.name.trim();
    if (name) by.set(name, (by.get(name) ?? 0) + s.distance);
  }
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  // The main road always; a second one only when it carries a quarter of the trip.
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).filter(([, d], i) => d >= total * (i === 0 ? 0.1 : 0.25)).slice(0, 2).map(([n]) => n);
  return top.join(' and ');
}

function assemble(legs: Alt[]): Alt {
  const coords: Array<[number, number]> = [];
  for (const l of legs) coords.push(...(coords.length ? l.coords.slice(1) : l.coords));
  return { km: legs.reduce((a, l) => a + l.km, 0), min: legs.reduce((a, l) => a + l.min, 0), coords, steps: legs.flatMap((l) => l.steps) };
}

const pick = (alts: Alt[], by: 'min' | 'km') => alts.reduce((a, b) => (b[by] < a[by] ? b : a));

/**
 * Up to four options, quickest first. With stops in between, whole routes are built from the
 * quickest (or shortest) road on each leg, since alternatives only exist between two points.
 */
export async function computeRouteOptions(points: LatLng[]): Promise<RouteOption[] | null> {
  if (points.length < 2 || points.length > MAX_POINTS) return null;
  const pairs = points.slice(1).map((p, i) => [points[i], p] as const);
  const legs = await mapLimited(pairs, CONCURRENCY, ([a, b]) => fetchLeg(a, b));
  if (legs.some((l) => !l)) return null;
  const all = legs as Alt[][];

  const fastest = assemble(all.map((l) => pick(l, 'min')));
  const shortest = assemble(all.map((l) => pick(l, 'km')));
  const candidates: Array<{ id: string; alt: Alt }> = [{ id: 'fastest', alt: fastest }];
  // Shortest only counts as a separate choice when it is a different road with a real saving.
  const sameAsFastest = all.every((l) => pick(l, 'km') === pick(l, 'min')) || fastest.km - shortest.km < 0.5;
  if (!sameAsFastest) candidates.push({ id: 'shortest', alt: shortest });
  if (all.length === 1) {
    // Other roads worth knowing about, unless they are far slower or longer than the best one.
    const taken = new Set([pick(all[0], 'min'), pick(all[0], 'km')]);
    all[0]
      .filter((a) => !taken.has(a) && a.min <= fastest.min * 1.6 + 10 && a.km <= fastest.km * 1.5 + 5)
      .slice(0, 2)
      .forEach((a, i) => candidates.push({ id: `alt${i + 1}`, alt: assemble([a]) }));
  }

  const minutes = fastest.min;
  const km = fastest.km;
  const out: RouteOption[] = candidates.map(({ id, alt }) => ({
    id,
    label: id === 'fastest' ? (sameAsFastest ? 'Fastest · shortest' : 'Fastest') : id === 'shortest' ? 'Shortest' : 'Alternative',
    via: viaOf(alt.steps),
    distanceKm: Math.round(alt.km * 10) / 10,
    durationMin: Math.round(alt.min),
    extraMin: Math.max(0, Math.round(alt.min - minutes)),
    extraKm: Math.round((alt.km - km) * 10) / 10,
    coordinates: thin(alt.coords),
    steps: alt.steps,
  }));
  return out.sort((a, b) => (a.id === 'fastest' ? -1 : b.id === 'fastest' ? 1 : a.durationMin - b.durationMin));
}
