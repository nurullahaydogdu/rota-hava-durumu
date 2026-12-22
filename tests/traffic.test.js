const test = require('node:test');
const assert = require('node:assert/strict');
require('./load').load('traffic.js');
const { TRAFFIC } = globalThis;

test('thin: uçları korur, sınırı aşmaz', () => {
  const co = Array.from({ length: 9001 }, (_, i) => [i, 0]), t = TRAFFIC.thin(co, 500);
  assert.equal(t.length, 500);
  assert.deepEqual([t[0][0], t[499][0]], [0, 9000]);
});

test('parse: trafikli/trafiksiz oranı yüzdeye çevirir', () => {
  const j = (a, b) => ({ routes: [{ summary: { travelTimeInSeconds: a, noTrafficTravelTimeInSeconds: b } }] });
  assert.ok(Math.abs(TRAFFIC.parse(j(1200, 1000)).pct - 20) < 1e-9);
  assert.equal(TRAFFIC.parse(j(900, 1000)).pct, 0);
  assert.equal(TRAFFIC.parse({}), null);
});

test('route: ileri kalkışta departAt gönderir, geçmişte göndermez; hata kodu taşınır', async () => {
  const urls = [], old = globalThis.fetch;
  globalThis.fetch = async (u) => { urls.push(new URL(u)); return { ok: urls.length < 3, status: 429, json: async () => ({ routes: [{ summary: { travelTimeInSeconds: 2, noTrafficTravelTimeInSeconds: 1 } }] }) }; };
  try {
    const co = [[32, 39], [33, 40]], now = 1800000000;
    await TRAFFIC.route('k', co, now + 7200, now); await TRAFFIC.route('k', co, now - 7200, now);
    assert.equal(urls[0].searchParams.get('departAt'), '2027-01-15T10:00:00Z');
    assert.equal(urls[1].searchParams.has('departAt'), false);
    assert.match(urls[0].pathname, /39\.00000,32\.00000:40\.00000,33\.00000/);
    await assert.rejects(TRAFFIC.route('k', co, 0, now), { code: 429 });
  } finally { globalThis.fetch = old; }
});
