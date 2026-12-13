/* Run: npx tsx scripts/test-route-options.ts   (OSRM is mocked) */
import assert from 'node:assert';
Object.assign(process.env, { SUPABASE_URL: 'http://localhost', SUPABASE_ANON_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', DATABASE_URL: 'x', JWT_SECRET: 'x'.repeat(40), GROQ_API_KEY: '' });

const road = (name: string, km: number, min: number) => ({ maneuver: { type: 'new name', modifier: 'straight' }, name, distance: km * 1000, duration: min * 60 });
const route = (km: number, min: number, bend: number, via: string) => ({
  distance: km * 1000, duration: min * 60,
  geometry: { coordinates: Array.from({ length: 50 }, (_, i) => [77 + i * 0.01, 11 + Math.sin(i / 8) * bend]) },
  legs: [{ steps: [road(via, km * 0.8, min * 0.8), road('Local Road', km * 0.2, min * 0.2)] }],
});
let requests: string[] = [];
let answer: (url: string) => unknown = () => ({ routes: [] });
(globalThis as { fetch: unknown }).fetch = async (input: RequestInfo | URL) => {
  const url = String(input); requests.push(url);
  return new Response(JSON.stringify(answer(url)), { status: 200 });
};

(async () => {
  const { computeRouteOptions } = await import('../src/services/routeOptions.service');
  const A = { lat: 11.0, lng: 77.0 }, B = { lat: 11.1, lng: 77.5 }, C = { lat: 11.2, lng: 78.0 };

  // 1. Two points: fastest first, a shorter but slower road offered as "Shortest", another road as "Alternative".
  answer = () => ({ routes: [route(120, 100, 0.0, 'NH44'), route(104, 118, 0.1, 'SH17'), route(130, 105, 0.2, 'NH544')] });
  let r = (await computeRouteOptions([A, B]))!;
  assert.deepEqual(r.map((o) => o.id), ['fastest', 'alt1', 'shortest']); // quickest first, then by time
  assert.equal(r[0].label, 'Fastest');
  assert.equal(r[0].via, 'NH44');
  assert.equal(r[0].durationMin, 100);
  assert.equal(r[2].label, 'Shortest');
  assert.equal(r[2].extraMin, 18);
  assert.equal(r[2].extraKm, -16);
  assert.equal(r[1].label, 'Alternative');
  assert.ok(r[0].coordinates[0][0] === 11 && r[0].coordinates.length <= 1201, 'lat/lng order, thinned');
  assert.ok(r[0].steps.length === 2 && r[0].steps[0].type === 'new name');

  // 2. When the quickest road is also the shortest, there is one option, labelled as both.
  answer = () => ({ routes: [route(100, 80, 0, 'NH44'), route(140, 120, 0.1, 'NH544')] });
  r = (await computeRouteOptions([A.lat === 11 ? { lat: 11.01, lng: 77.0 } : A, B]))!;
  assert.equal(r[0].label, 'Fastest · shortest');
  assert.ok(!r.some((o) => o.id === 'shortest'));

  // 3. A road far longer and slower than the best is not offered.
  answer = () => ({ routes: [route(100, 80, 0, 'NH44'), route(400, 400, 0.3, 'Far Road')] });
  r = (await computeRouteOptions([{ lat: 11.02, lng: 77.0 }, B]))!;
  assert.equal(r.length, 1);

  // 4. With a stop in between the route is built from both legs, and each leg is asked for once (and cached after).
  requests = [];
  answer = () => ({ routes: [route(50, 40, 0, 'NH44')] });
  r = (await computeRouteOptions([{ lat: 11.03, lng: 77.0 }, B, C]))!;
  assert.equal(requests.length, 2);
  assert.equal(r[0].distanceKm, 100);
  assert.equal(r[0].durationMin, 80);
  assert.equal(r[0].coordinates.length, 99, 'legs joined without repeating the shared point');
  requests = [];
  await computeRouteOptions([{ lat: 11.03, lng: 77.0 }, B, C]);
  assert.equal(requests.length, 0, 'cached');

  // 5. If the routing server has no answer for a leg there is no route.
  answer = () => ({ routes: [] });
  assert.equal(await computeRouteOptions([{ lat: 12.5, lng: 77 }, { lat: 12.6, lng: 77 }]), null);
  assert.equal(await computeRouteOptions([A]), null);
  console.log('ALL PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
