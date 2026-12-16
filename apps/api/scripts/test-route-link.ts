import assert from 'node:assert/strict';
import { parseDirectionsUrl, resolveRouteLink } from '../src/services/mapLink.service';

(async () => {
  const a = parseDirectionsUrl('https://www.google.com/maps/dir/Chennai/12.9716,77.5946/Mysuru,+Karnataka/@12.5,77.2,8z/data=!4m2');
  assert.deepEqual(a, [{ name: 'Chennai' }, { name: '', lat: 12.9716, lng: 77.5946 }, { name: 'Mysuru, Karnataka' }]);
  const b = parseDirectionsUrl('https://www.google.com/maps/dir/?api=1&origin=13.08,80.27&destination=12.30,76.65&waypoints=12.97,77.59|12.5,77.2&travelmode=driving');
  assert.equal(b?.length, 4);
  assert.deepEqual(b?.[3], { name: '', lat: 12.3, lng: 76.65 });
  assert.equal(parseDirectionsUrl('https://example.com/maps/dir/A/B'), null);
  assert.equal(parseDirectionsUrl('https://www.google.com/maps/place/Foo/@1,2,3z'), null);
  assert.equal(parseDirectionsUrl('https://www.google.com/maps/dir/Chennai/'), null);

  // Coordinates only: no geocoding, names come from reverse lookup (mocked).
  const f = async (u: string) => new Response(JSON.stringify({ name: 'Spot', display_name: 'Spot, Area' }), { status: 200 });
  const r = await resolveRouteLink('see https://www.google.com/maps/dir/13.08,80.27/12.97,77.59/12.30,76.65/', f as never);
  assert.equal(r.length, 3);
  assert.equal(r[1].lat, 12.97);
  await assert.rejects(() => resolveRouteLink('hello'), /directions link/);
  const many = 'https://www.google.com/maps/dir/' + Array.from({ length: 13 }, (_, i) => `1${i}.5,77.5`).join('/');
  await assert.rejects(() => resolveRouteLink(many, f as never), /12 stops/);
  console.log('ALL PASSED');
})();
