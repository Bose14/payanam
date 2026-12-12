import { UA, haversineKm } from './route.service';
import { runOverpass, type OverpassElement } from './overpass.service';

/**
 * Place search as you type, like a map app: many results (towns, landmarks, waterfalls,
 * restaurants, fuel stations), biased toward where the rider is or where the route runs.
 * Photon (OpenStreetMap) is the main source because it is built for typing; Nominatim adds
 * anything it missed.
 */

export interface PlaceSuggestion {
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  kind?: string;
  country?: string;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string; street?: string; housenumber?: string; city?: string; district?: string; county?: string;
    state?: string; country?: string; countrycode?: string; osm_key?: string; osm_value?: string;
  };
}
interface NominatimHit { lat: string; lon: string; display_name: string; type?: string; class?: string }

const cache = new Map<string, { at: number; items: PlaceSuggestion[] }>();

async function getJson<T>(url: string, ms: number): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: { 'Accept-Language': 'en', 'User-Agent': UA }, signal: AbortSignal.timeout(ms) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

const humanize = (v: string) => v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function fromPhoton(f: PhotonFeature): PlaceSuggestion | null {
  const p = f.properties;
  const name = (p.name || [p.housenumber, p.street].filter(Boolean).join(' ')).trim();
  if (!name || !f.geometry?.coordinates) return null;
  const area = [p.district || p.city, p.county, p.state].filter((x, i, a): x is string => !!x && x !== name && a.indexOf(x) === i);
  const subtitle = [...area.slice(0, 2), p.countrycode && p.countrycode !== 'IN' ? p.country : ''].filter(Boolean).join(', ');
  const kind = p.osm_value && p.osm_value !== 'yes' ? humanize(p.osm_value) : undefined;
  return { name, subtitle, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], kind, country: p.countrycode };
}

function fromNominatim(h: NominatimHit): PlaceSuggestion {
  const parts = h.display_name.split(',').map((s) => s.trim());
  return {
    name: parts[0], subtitle: parts.slice(1, 3).join(', '), lat: parseFloat(h.lat), lng: parseFloat(h.lon),
    kind: h.type && h.type !== 'yes' ? humanize(h.type) : undefined,
  };
}

/** What people type when they want a kind of shop rather than a named place, and the map tags that match it. */
const CATEGORIES: Array<{ words: RegExp; label: string; tags: string[]; unnamedOk?: boolean }> = [
  { words: /\b(tea|chai|tea stall|tea shop|tea kadai)\b/i, label: 'Tea stall', tags: ['["shop"="tea"]', '["amenity"="cafe"]'] },
  { words: /\b(coffee|cafe|caf[eé])\b/i, label: 'Cafe', tags: ['["amenity"="cafe"]'] },
  { words: /\b(dhaba|restaurant|mess|tiffin|biryani|meals)\b/i, label: 'Restaurant', tags: ['["amenity"~"^(restaurant|fast_food|food_court)$"]'] },
  { words: /\b(bakery|sweet|sweets|ice ?cream|juice)\b/i, label: 'Bakery / sweets', tags: ['["shop"~"^(bakery|pastry|confectionery|sweets)$"]', '["amenity"="ice_cream"]'] },
  { words: /\b(shop|store|kirana|grocery|supermarket|provision|general store)\b/i, label: 'Shop / store', tags: ['["shop"~"^(convenience|supermarket|general|greengrocer|department_store)$"]'] },
  { words: /\b(medical|pharmacy|chemist|hospital|clinic|doctor)\b/i, label: 'Pharmacy / hospital', tags: ['["amenity"~"^(pharmacy|hospital|clinic|doctors)$"]'] },
  { words: /\b(atm|bank)\b/i, label: 'ATM / bank', tags: ['["amenity"~"^(atm|bank)$"]'], unnamedOk: true },
  { words: /\b(petrol|fuel|pump|gas)\b/i, label: 'Fuel station', tags: ['["amenity"="fuel"]'] },
  { words: /\b(mechanic|garage|puncture|tyre|tire|bike repair|workshop|service centre|service center)\b/i, label: 'Bike repair / garage', tags: ['["shop"~"^(motorcycle_repair|motorcycle|car_repair|tyres)$"]'] },
  { words: /\b(toilet|restroom|washroom|drinking water)\b/i, label: 'Restroom / water', tags: ['["amenity"~"^(toilets|drinking_water)$"]'], unnamedOk: true },
  { words: /\b(ev|charging|charger)\b/i, label: 'EV charging', tags: ['["amenity"="charging_station"]'], unnamedOk: true },
  { words: /\b(hotel|lodge|stay|homestay|resort)\b/i, label: 'Stay', tags: ['["tourism"~"^(hotel|guest_house|resort|motel|hostel)$"]'] },
];

/** Strips everything but letters, numbers and spaces so the text is safe inside an Overpass regex. */
const regexSafe = (q: string) => q.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

function fromOverpass(el: OverpassElement, label: string, bias: { lat: number; lng: number }, unnamedOk: boolean): (PlaceSuggestion & { d: number }) | null {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  const tags = el.tags ?? {};
  const name = (tags['name:en'] || tags.name || '').trim() || (unnamedOk ? label : '');
  if (name.length < 2) return null;
  const d = haversineKm(bias, { lat, lng });
  const town = tags['addr:city'] || tags['addr:suburb'] || tags['addr:place'] || '';
  return { name, subtitle: [label, town, `${d < 10 ? d.toFixed(1) : Math.round(d)} km away`].filter(Boolean).join(' · '), lat, lng, kind: label, country: 'IN', d };
}

/**
 * Shops and services near the rider that the general search misses: "tea", "medical shop",
 * "puncture" give the nearest ones; any other text is looked for in the names of nearby shops.
 */
export async function searchNearby(q: string, bias: { lat: number; lng: number }, byNameToo: boolean): Promise<PlaceSuggestion[]> {
  const around = (km: number) => `(around:${km * 1000},${bias.lat.toFixed(5)},${bias.lng.toFixed(5)})`;
  const matched = CATEGORIES.filter((c) => c.words.test(q));
  const parts: string[] = [];
  for (const c of matched) for (const t of c.tags) parts.push(`nwr${t}${c.unnamedOk ? '' : '["name"]'}${around(12)};`);
  const text = regexSafe(q);
  if (byNameToo && text.length >= 3) {
    for (const key of ['shop', 'amenity', 'tourism', 'leisure', 'craft']) parts.push(`nwr["name"~"${text}",i]["${key}"]${around(25)};`);
  }
  if (parts.length === 0) return [];
  const els = await runOverpass(`[out:json][timeout:8];\n(\n${parts.join('\n')}\n);\nout center tags 120;`, 7000);
  if (!els) return [];
  const out: Array<PlaceSuggestion & { d: number }> = [];
  for (const el of els) {
    const tags = el.tags ?? {};
    const cat = matched.find((c) => c.tags.some((t) => matchesTag(t, tags)));
    const hit = fromOverpass(el, cat?.label ?? humanize(tags.shop || tags.amenity || tags.tourism || tags.leisure || tags.craft || 'Place'), bias, !!cat?.unnamedOk);
    if (hit) out.push(hit);
  }
  out.sort((a, b) => a.d - b.d);
  return out.slice(0, 10).map(({ d: _d, ...rest }) => rest);
}

/** Does an element match one of the simple tag filters written above, such as ["amenity"~"^(a|b)$"]? */
function matchesTag(filter: string, tags: Record<string, string>): boolean {
  const m = filter.match(/^\["(\w+)"(=|~)"(.*)"\]$/);
  if (!m) return false;
  const v = tags[m[1]];
  if (v === undefined) return false;
  return m[2] === '=' ? v === m[3] : new RegExp(m[3]).test(v);
}

export async function suggestPlaces(query: string, bias?: { lat: number; lng: number }): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  const key = `${q.toLowerCase()}|${bias ? `${bias.lat.toFixed(1)},${bias.lng.toFixed(1)}` : ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.items;

  const enc = encodeURIComponent(q);
  const biasQs = bias ? `&lat=${bias.lat}&lon=${bias.lng}&location_bias_scale=0.35` : '';
  const [photon, nominatim] = await Promise.all([
    getJson<{ features?: PhotonFeature[] }>(`https://photon.komoot.io/api/?q=${enc}&limit=14&lang=en${biasQs}`, 5000),
    getJson<NominatimHit[]>(`https://nominatim.openstreetmap.org/search?q=${enc}&format=json&limit=8&countrycodes=in`, 5000),
  ]);

  const general: PlaceSuggestion[] = [
    ...(photon?.features ?? []).map(fromPhoton).filter((x): x is PlaceSuggestion => !!x),
    ...(Array.isArray(nominatim) ? nominatim.map(fromNominatim) : []),
  ].filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));

  // Local shops: when the text names a kind of shop, the nearest ones lead. When the general search
  // found little, shop names near the rider are searched too.
  let local: PlaceSuggestion[] = [];
  const isCategory = CATEGORIES.some((c) => c.words.test(q));
  if (bias && (isCategory || general.length < 6)) local = await searchNearby(q, bias, general.length < 6).catch(() => []);
  const all = isCategory ? [...local, ...general] : [...general, ...local];

  const seen = new Set<string>();
  const unique = all.filter((s) => {
    const k = `${s.name.toLowerCase()}|${s.lat.toFixed(2)}|${s.lng.toFixed(2)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Riders are mostly in India: Indian results first, the rest after, order otherwise kept.
  const items = [...unique.filter((s) => !s.country || s.country === 'IN'), ...unique.filter((s) => s.country && s.country !== 'IN')].slice(0, 12);

  if (items.length) {
    cache.set(key, { at: Date.now(), items });
    if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  }
  return items;
}
