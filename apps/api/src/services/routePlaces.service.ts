import { nearestOnPath, type LatLng, type RoutePath } from './route.service';
import { runOverpass, type OverpassElement } from './overpass.service';

/**
 * Real places that lie ON the road route, read from OpenStreetMap (Overpass).
 *
 * Only places inside a narrow corridor around the route are returned, so a suggestion is never
 * on a separate track. Each place carries its position along the route (km from the start) and
 * how far it is from the road, so the itinerary and the "add a stop" list can order them.
 */

export type PoiKind =
  | 'waterfall' | 'viewpoint' | 'attraction' | 'fort' | 'temple' | 'peak' | 'beach' | 'lake'
  | 'restaurant' | 'cafe' | 'fuel' | 'hotel'
  // Local shops and services. Only returned for the "add a stop" list, not for the AI itinerary.
  | 'tea' | 'fastfood' | 'sweets' | 'shop' | 'medical' | 'atm' | 'repair' | 'restroom' | 'ev' | 'camp';

type PoiStopType = 'fuel_stop' | 'stay' | 'attraction' | 'meal' | 'rest';

export interface RoutePoi {
  id: string;
  name: string;
  lat: number;
  lng: number;
  kind: PoiKind;
  /** the stop type used by the itinerary */
  type: PoiStopType;
  /** km from the start of the route to the nearest point of the road */
  km: number;
  /** km from the road */
  offKm: number;
  score: number;
}

const KIND_INFO: Record<PoiKind, { type: PoiStopType; base: number; maxOffKm: number }> = {
  waterfall: { type: 'attraction', base: 10, maxOffKm: 10 },
  viewpoint: { type: 'attraction', base: 9, maxOffKm: 8 },
  attraction: { type: 'attraction', base: 7, maxOffKm: 8 },
  fort: { type: 'attraction', base: 8, maxOffKm: 8 },
  temple: { type: 'attraction', base: 6, maxOffKm: 6 },
  peak: { type: 'attraction', base: 6, maxOffKm: 8 },
  beach: { type: 'attraction', base: 7, maxOffKm: 6 },
  lake: { type: 'attraction', base: 6, maxOffKm: 6 },
  restaurant: { type: 'meal', base: 4, maxOffKm: 2.5 },
  cafe: { type: 'rest', base: 4, maxOffKm: 2.5 },
  fuel: { type: 'fuel_stop', base: 3, maxOffKm: 2 },
  hotel: { type: 'stay', base: 4, maxOffKm: 3 },
  tea: { type: 'rest', base: 4, maxOffKm: 2 },
  fastfood: { type: 'meal', base: 3, maxOffKm: 2 },
  sweets: { type: 'rest', base: 3, maxOffKm: 2 },
  shop: { type: 'rest', base: 2, maxOffKm: 1.5 },
  medical: { type: 'rest', base: 3, maxOffKm: 3 },
  atm: { type: 'rest', base: 2, maxOffKm: 1.5 },
  repair: { type: 'rest', base: 3, maxOffKm: 2.5 },
  restroom: { type: 'rest', base: 2, maxOffKm: 1.5 },
  ev: { type: 'fuel_stop', base: 2, maxOffKm: 2 },
  camp: { type: 'stay', base: 5, maxOffKm: 6 },
};

/** The kinds the AI itinerary and the first version of this list used. */
const CORE_KINDS = new Set<PoiKind>(['waterfall', 'viewpoint', 'attraction', 'fort', 'temple', 'peak', 'beach', 'lake', 'restaurant', 'cafe', 'fuel', 'hotel']);

/** Kinds that are useful even when nobody has typed their name into the map. */
const UNNAMED_OK = new Set<PoiKind>(['atm', 'restroom', 'ev']);

export const KIND_LABEL: Record<PoiKind, string> = {
  waterfall: 'Waterfall', viewpoint: 'Viewpoint', attraction: 'Attraction', fort: 'Fort / heritage',
  temple: 'Temple', peak: 'Peak', beach: 'Beach', lake: 'Lake', restaurant: 'Restaurant',
  cafe: 'Cafe / tea', fuel: 'Fuel station', hotel: 'Stay',
  tea: 'Tea stall', fastfood: 'Fast food', sweets: 'Bakery / sweets', shop: 'Shop / store', medical: 'Pharmacy / hospital',
  atm: 'ATM / bank', repair: 'Bike repair / garage', restroom: 'Restroom / water', ev: 'EV charging', camp: 'Camping',
};

function classify(t: Record<string, string>): PoiKind | null {
  if (t.natural === 'waterfall' || t.waterway === 'waterfall') return 'waterfall';
  if (t.tourism === 'viewpoint') return 'viewpoint';
  if (t.natural === 'peak') return 'peak';
  if (t.natural === 'beach') return 'beach';
  if (t.natural === 'water' && t.name && (t.water === 'lake' || t.water === 'reservoir')) return 'lake';
  if (t.historic && ['fort', 'castle', 'monument', 'ruins', 'palace'].includes(t.historic)) return 'fort';
  if (t.amenity === 'place_of_worship' && (t.wikidata || t.wikipedia)) return 'temple';
  if (t.tourism && ['attraction', 'museum', 'zoo', 'theme_park', 'artwork'].includes(t.tourism)) return 'attraction';
  if (t.shop === 'tea' || (t.amenity === 'cafe' && (t.cuisine === 'tea' || /\b(tea|chai|tiffin)\b/i.test(t.name ?? '')))) return 'tea';
  if (t.amenity === 'restaurant') return 'restaurant';
  if (t.amenity === 'cafe') return 'cafe';
  if (t.amenity === 'fast_food' || t.amenity === 'food_court') return 'fastfood';
  if (t.shop && ['bakery', 'pastry', 'confectionery', 'sweets'].includes(t.shop) || t.amenity === 'ice_cream') return 'sweets';
  if (t.shop && ['convenience', 'supermarket', 'general', 'greengrocer', 'department_store', 'mall'].includes(t.shop)) return 'shop';
  if (t.amenity && ['pharmacy', 'hospital', 'clinic', 'doctors'].includes(t.amenity)) return 'medical';
  if (t.amenity === 'atm' || t.amenity === 'bank') return 'atm';
  if (t.shop && ['motorcycle_repair', 'motorcycle', 'car_repair', 'tyres'].includes(t.shop)) return 'repair';
  if (t.amenity === 'toilets' || t.amenity === 'drinking_water') return 'restroom';
  if (t.amenity === 'charging_station') return 'ev';
  if (t.tourism === 'camp_site' || t.tourism === 'caravan_site') return 'camp';
  if (t.amenity === 'fuel') return 'fuel';
  if (t.tourism && ['hotel', 'guest_house', 'resort', 'motel', 'hostel'].includes(t.tourism)) return 'hotel';
  return null;
}

function scoreOf(kind: PoiKind, tags: Record<string, string>, offKm: number): number {
  let s = KIND_INFO[kind].base;
  if (tags.wikidata) s += 3;
  if (tags.wikipedia) s += 2;
  if (tags.website || tags['contact:website']) s += 1;
  if (tags.opening_hours) s += 0.5;
  if (tags.cuisine || tags.brand || tags.stars) s += 0.5;
  if (tags.tourism === 'attraction' && tags.name) s += 0.5;
  return s - offKm * 0.4;
}

/** Corridor query for one stretch of the road. Scenic places may be a little off the road, services may not. */
function buildQuery(points: LatLng[], full: boolean): string {
  const coords = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(',');
  const scenic = `(around:9000,${coords})`;
  const service = `(around:2500,${coords})`;
  return `[out:json][timeout:18];
(
  nwr["natural"="waterfall"]["name"]${scenic};
  nwr["waterway"="waterfall"]["name"]${scenic};
  nwr["tourism"~"^(viewpoint|attraction|museum|zoo|theme_park)$"]["name"]${scenic};
  nwr["historic"~"^(fort|castle|monument|ruins|palace)$"]["name"]${scenic};
  nwr["natural"~"^(peak|beach)$"]["name"]${scenic};
  nwr["amenity"="place_of_worship"]["name"]["wikidata"]${scenic};
  nwr["amenity"~"^(restaurant|cafe|fuel)$"]["name"]${service};
  nwr["tourism"~"^(hotel|guest_house|resort)$"]["name"]${service};${full ? `
  nwr["shop"~"^(tea|bakery|pastry|confectionery|sweets|convenience|supermarket|general|greengrocer|department_store|motorcycle_repair|motorcycle|car_repair|tyres)$"]["name"]${service};
  nwr["amenity"~"^(fast_food|food_court|ice_cream|pharmacy|hospital|clinic|doctors|bank|charging_station)$"]["name"]${service};
  nwr["amenity"~"^(atm|toilets|drinking_water|charging_station)$"]${service};
  nwr["tourism"~"^(camp_site|caravan_site)$"]["name"]${scenic};` : ''}
);
out center tags ${full ? 1500 : 500};`;
}

/** Splits the road into stretches of about `chunkKm` and samples a point every `stepKm`. */
function corridors(path: RoutePath, chunkKm = 60, stepKm = 6): LatLng[][] {
  const out: LatLng[][] = [];
  let current: LatLng[] = [];
  let lastKm = -Infinity;
  let chunkStart = 0;
  for (let i = 0; i < path.points.length; i++) {
    const km = path.cumKm[i];
    if (km - lastKm >= stepKm || i === path.points.length - 1) {
      current.push(path.points[i]);
      lastKm = km;
    }
    if (km - chunkStart >= chunkKm && current.length > 1) {
      out.push(current);
      // keep the last point so neighbouring stretches overlap and nothing falls in a gap
      current = [current[current.length - 1]];
      chunkStart = km;
    }
  }
  if (current.length > 1 || out.length === 0) out.push(current.length === 1 ? [current[0], current[0]] : current);
  return out;
}

const cache = new Map<string, { at: number; pois: RoutePoi[] }>();

export type PoiScope = 'core' | 'all';
const CACHE_MS = 30 * 60 * 1000;

function routeKey(path: RoutePath): string {
  const f = path.points[0];
  const m = path.points[Math.floor(path.points.length / 2)];
  const l = path.points[path.points.length - 1];
  return [f, m, l].map((p) => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`).join('|') + `|${Math.round(path.totalKm)}`;
}

/**
 * Named places along the route, in route order. Never throws: when Overpass is unreachable the
 * list is empty and callers fall back to what they did before.
 */
export async function poisAlongRoute(path: RoutePath, opts: { maxPerKind?: number; scope?: PoiScope } = {}): Promise<RoutePoi[]> {
  const full = opts.scope === 'all';
  const key = `${routeKey(path)}|${full ? 'all' : 'core'}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.pois;

  // The fuller query returns many more places, so each stretch of road is shorter to stay under Overpass limits.
  const stretches = corridors(path, full ? 40 : 60).slice(0, full ? 32 : 24);
  const results: Array<OverpassElement[] | null> = [];
  // Overpass is a shared service: a few at a time.
  for (let i = 0; i < stretches.length; i += 4) {
    results.push(...(await Promise.all(stretches.slice(i, i + 4).map((s) => runOverpass(buildQuery(s, full))))));
  }
  if (results.every((r) => r === null)) return [];

  const seen = new Set<string>();
  const pois: RoutePoi[] = [];
  for (const el of results.flat()) {
    if (!el?.tags) continue;
    let kind = classify(el.tags);
    if (!kind) continue;
    if (!full) {
      // The AI itinerary keeps its original kinds. A tea shop counted as a cafe there, as before.
      if (kind === 'tea' && el.tags.amenity === 'cafe') kind = 'cafe';
      if (!CORE_KINDS.has(kind)) continue;
    }
    let name = (el.tags['name:en'] || el.tags.name || '').trim();
    if (name.length < 2 && UNNAMED_OK.has(kind)) name = KIND_LABEL[kind];
    if (name.length < 2) continue;
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    // Unnamed ATMs and restrooms are different places: tell them apart by position instead of name.
    const dedupe = UNNAMED_OK.has(kind) && name === KIND_LABEL[kind]
      ? `${kind}:${el.type}${el.id}`
      : `${kind}:${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
    if (seen.has(dedupe)) continue;

    const near = nearestOnPath(path, { lat, lng });
    const info = KIND_INFO[kind];
    if (near.distKm > info.maxOffKm) continue;
    seen.add(dedupe);
    pois.push({
      id: `${el.type[0]}${el.id}`,
      name,
      lat,
      lng,
      kind,
      type: info.type,
      km: Math.round(path.cumKm[near.index] * 10) / 10,
      offKm: Math.round(near.distKm * 10) / 10,
      score: scoreOf(kind, el.tags, near.distKm),
    });
  }

  // Cap noisy kinds so a long highway does not return a thousand fuel stations.
  const cap = opts.maxPerKind ?? (full ? 80 : 60);
  const byKind = new Map<PoiKind, RoutePoi[]>();
  for (const p of pois) (byKind.get(p.kind) ?? byKind.set(p.kind, []).get(p.kind)!).push(p);
  const kept = [...byKind.values()].flatMap((list) => list.sort((a, b) => b.score - a.score).slice(0, cap));
  kept.sort((a, b) => a.km - b.km);

  if (kept.length) cache.set(key, { at: Date.now(), pois: kept });
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return kept;
}
