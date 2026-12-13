import { UA } from './route.service';

/** One Overpass element (a node, way or relation) with its tags and a centre point. */
export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function askOverpass(url: string, query: string, timeoutMs: number): Promise<OverpassElement[]> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${res.status}`);
  const json = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
  // Overpass answers 200 with an empty list and a remark when it ran out of time or memory.
  if (!json.elements?.length && json.remark) throw new Error(json.remark.slice(0, 80));
  return json.elements ?? [];
}

/** Asks every mirror at once and takes the first answer: any one of them being down costs nothing. */
export async function runOverpass(query: string, timeoutMs = 20000): Promise<OverpassElement[] | null> {
  const reasons: string[] = [];
  const first = await new Promise<OverpassElement[] | null>((resolve) => {
    let pending = ENDPOINTS.length;
    for (const u of ENDPOINTS) {
      askOverpass(u, query, timeoutMs).then(resolve, (e: Error) => {
        reasons.push(`${new URL(u).host}: ${e.message}`);
        if (--pending === 0) resolve(null);
      });
    }
  });
  if (!first) console.warn(`[overpass] every mirror failed: ${reasons.join('; ')}`);
  return first;
}
