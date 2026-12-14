/* Run: npx tsx scripts/test-group-glance.ts */
import assert from 'node:assert';
import { computeGlance, formatGap, type GlanceRider } from '../../web/src/utils/groupGlance';

const r = (userId: string, name: string, alongM: number | null, extra: Partial<GlanceRider> = {}): GlanceRider =>
  ({ userId, name, isMe: false, alongM, offline: false, ...extra });
const as = (meId: string, riders: GlanceRider[]) => riders.map((x) => ({ ...x, isMe: x.userId === meId }));

// Distances read well.
assert.equal(formatGap(400), '400 m');
assert.equal(formatGap(1500), '1.5 km');
assert.equal(formatGap(12000), '12 km');

const together = [r('a', 'Arun Kumar', 10000, { isCaptain: true }), r('b', 'Bala', 9500), r('c', 'Ravi', 9000)];

// 1. Together: the front rider hears how far back the last rider is, the back rider how far the leader is, the middle just "together".
let g = computeGlance(as('a', together));
assert.deepEqual([g.level, g.role, g.headline, g.detail, g.interrupt], ['ok', 'front', 'Group together', 'Last rider 1.0 km back', false]);
g = computeGlance(as('c', together));
assert.deepEqual([g.level, g.role, g.detail], ['ok', 'back', 'Leader 1.0 km ahead']);
g = computeGlance(as('b', together));
assert.deepEqual([g.level, g.role, g.headline], ['ok', 'middle', 'Group together']);

// 2. Ravi falls 4 km behind: amber. The leader and Ravi are told; the middle rider sees it but is not buzzed.
const split = [r('a', 'Arun Kumar', 10000, { isCaptain: true }), r('b', 'Bala', 9800), r('c', 'Ravi', 5800)];
g = computeGlance(as('a', split));
assert.deepEqual([g.level, g.headline, g.interrupt], ['warn', 'Ravi is 4.0 km back', true]);
g = computeGlance(as('c', split));
assert.deepEqual([g.level, g.role, g.headline, g.interrupt], ['warn', 'back', '2 riders 4.0 km ahead', true]);
g = computeGlance(as('b', split));
assert.equal(g.interrupt, false, 'the middle rider is not buzzed for a gap');
assert.equal(g.level, 'warn', 'but sees the colour');

// 3. Twice the allowed gap is red. The limit is the group\'s to set.
assert.equal(computeGlance(as('a', [r('a', 'A', 10000), r('c', 'R', 3000)])).level, 'alert');
assert.equal(computeGlance(as('a', split), { gapM: 5000 }).level, 'ok');

// 4. Lost signal: amber, with who and since when, and everyone is told.
g = computeGlance(as('b', [r('a', 'Arun', 10000), r('b', 'Bala', 9800), r('c', 'Ravi', null, { offline: true, ageLabel: '6 min ago' })]));
assert.deepEqual([g.level, g.headline, g.detail, g.interrupt], ['warn', 'Ravi offline', 'Last seen 6 min ago', true]);

// 5. SOS beats everything, for everyone, and names the rider.
const withSos = [r('a', 'Arun', 10000), r('b', 'Bala', 9800, { quickStatus: 'SOS' }), r('c', 'Ravi', 5000)];
g = computeGlance(as('a', withSos));
assert.deepEqual([g.level, g.headline, g.interrupt], ['alert', 'SOS from Bala', true]);
g = computeGlance(as('b', withSos));
assert.equal(g.headline, 'SOS sent');

// 6. Alone, or without route positions: calm, no false alarms.
assert.equal(computeGlance(as('a', [r('a', 'Arun', 100)])).headline, 'Only you here');
g = computeGlance(as('a', [r('a', 'Arun', null), r('b', 'Bala', null)]));
assert.deepEqual([g.level, g.interrupt], ['ok', false]);

console.log('ALL PASSED');
