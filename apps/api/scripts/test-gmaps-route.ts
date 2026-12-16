import assert from 'node:assert/strict';
import { buildGoogleMapsRouteUrls } from '../../web/src/utils/googleMapsRoute';

const pt = (i: number) => ({ lat: 10 + i, lng: 70 + i });
assert.deepEqual(buildGoogleMapsRouteUrls([pt(0)]), []);
const two = buildGoogleMapsRouteUrls([pt(0), pt(1)]);
assert.equal(two.length, 1);
assert.ok(two[0].includes('origin=10.000000,70.000000') && two[0].includes('destination=11.000000,71.000000'));
assert.ok(!two[0].includes('waypoints'));
const five = buildGoogleMapsRouteUrls([0, 1, 2, 3, 4].map(pt));
assert.equal(five.length, 1);
assert.ok(five[0].includes(`waypoints=${encodeURIComponent('11.000000,71.000000|12.000000,72.000000|13.000000,73.000000')}`));
// 10 points fit one link (start + 8 + end); 11 points need two, sharing the joint.
assert.equal(buildGoogleMapsRouteUrls(Array.from({ length: 10 }, (_, i) => pt(i))).length, 1);
const eleven = buildGoogleMapsRouteUrls(Array.from({ length: 11 }, (_, i) => pt(i)));
assert.equal(eleven.length, 2);
assert.ok(eleven[0].includes('destination=19.000000,79.000000') && eleven[1].includes('origin=19.000000,79.000000') && eleven[1].includes('destination=20.000000,80.000000'));
const nineteen = buildGoogleMapsRouteUrls(Array.from({ length: 19 }, (_, i) => pt(i)));
assert.equal(nineteen.length, 2);
assert.ok(nineteen[1].includes('destination=28.000000,88.000000'));
console.log('ALL PASSED');
