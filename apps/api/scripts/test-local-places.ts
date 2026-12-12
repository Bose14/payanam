/* Run: npx tsx scripts/test-local-places.ts   (every network call is mocked) */
import assert from 'node:assert';
Object.assign(process.env, { SUPABASE_URL: 'http://localhost', SUPABASE_ANON_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', DATABASE_URL: 'x', JWT_SECRET: 'x'.repeat(40), GROQ_API_KEY: '' });

const here = { lat: 11.0, lng: 77.0 };
const node = (id: number, dLat: number, tags: Record<string, string>) => ({ type: 'node', id, lat: here.lat + dLat, lon: here.lng, tags });
let overpassBodies: string[] = [];
let overpassElements: unknown[] = [];
(globalThis as { fetch: unknown }).fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  if (url.includes('overpass')) { overpassBodies.push(decodeURIComponent(String(init?.body))); return json({ elements: overpassElements }); }
  if (url.includes('photon') || url.includes('nominatim')) return json(url.includes('photon') ? { features: [] } : []);
  return json({});
};

(async () => {
  const { suggestPlaces } = await import('../src/services/placeSearch.service');

  // 1. "tea" near the rider: nearest tea stalls first, with distance, no unnamed shops.
  overpassElements = [
    node(1, 0.09, { name: 'Far Tea Kadai', amenity: 'cafe' }),
    node(2, 0.01, { name: 'Murugan Tea Stall', shop: 'tea' }),
    node(3, 0.02, { amenity: 'cafe' }),
  ];
  let r = await suggestPlaces('tea', here);
  assert.deepEqual(r.map((x) => x.name), ['Murugan Tea Stall', 'Far Tea Kadai']);
  assert.ok(r[0].subtitle.includes('km away') && r[0].subtitle.startsWith('Tea stall'));
  assert.ok(overpassBodies[0].includes('"shop"="tea"') && overpassBodies[0].includes('around:12000'));

  // 2. A shop name the general search does not know is found by name near the rider.
  overpassBodies = []; overpassElements = [node(4, 0.005, { name: 'Sri Annapoorna Sweets', shop: 'confectionery' })];
  r = await suggestPlaces('annapoorna', here);
  assert.equal(r[0].name, 'Sri Annapoorna Sweets');
  assert.ok(overpassBodies[0].includes('"name"~"annapoorna",i'));

  // 3. Unnamed ATMs are still listed, as "ATM / bank"; unnamed shops are not.
  overpassElements = [node(5, 0.01, { amenity: 'atm' })];
  r = await suggestPlaces('atm', here);
  assert.equal(r[0].name, 'ATM / bank');

  // 4. Typed text can not break out of the query.
  overpassBodies = []; overpassElements = [];
  await suggestPlaces('x"]; out; (a', here).catch(() => {});
  assert.ok(!overpassBodies.some((b) => b.includes('x"]')), 'quotes are removed');

  // 5. Without a position there is no nearby search.
  overpassBodies = [];
  await suggestPlaces('chai', undefined);
  assert.equal(overpassBodies.length, 0);
  console.log('ALL PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
