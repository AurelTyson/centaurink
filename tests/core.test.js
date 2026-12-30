// Geometry and G-code, without a browser
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
globalThis.ClipperLib = require('clipper-lib');
const app = path.join(__dirname, '../docs/app/'),
  C = require(app + 'core.js');

const pen = { d: 9, z: 5, lift: 15, vd: 50, vt: 150, acc: 1500, ox: 0, oy: 0 },
  A5 = { w: 210, h: 148, x: 23, y: 28, m: 5 },
  SHEETS = {
    A5,
    'A5 portrait': { w: 148, h: 210, x: 54, y: 0, m: 5 },
    'larger than the bed': { w: 300, h: 300, x: 0, y: 0, m: 0 },
  };
const program = (lines) => lines.join('\n');

test('reads SVG paths and transforms', () => {
  const p = C.flatten('M0 0h10v10H0zm20 0a5 5 0 1010 0 5 5 0 10-10 0M1-1.5.5.5');
  assert.equal(p.length, 3);
  assert.ok(Math.abs(C.bounds([p[1].p])[2] - 30) < 0.05);
  assert.deepEqual(
    C.matrix('translate(10 5) rotate(90) scale(2)').map((v) => +v.toFixed(3) + 0),
    [0, 2, -2, 0, 10, 5],
  );
});

test('hatches and merges shapes', () => {
  const box = [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
      [0, 0],
    ],
    other = [
      [10, 5],
      [30, 5],
      [30, 15],
      [10, 15],
      [10, 5],
    ];
  const h = C.hatch([box], 1, 0);
  assert.equal(h.length, 1);
  assert.ok(Math.abs(C.len(h[0]) - 209) < 1.5);
  assert.equal(C.union([box, other]).length, 1);
});

test('writes accented text with every bundled font', () => {
  for (const { id } of JSON.parse(fs.readFileSync(app + 'fonts/index.json'))) {
    const font = JSON.parse(fs.readFileSync(`${app}fonts/${id}.json`)),
      t = C.text(font, {
        text: 'Joyeuses fêtes, cœur Àçù !',
        size: 9,
        align: 'center',
        line: 1.2,
        mode: 'line',
        gap: 0.5,
        angle: 45,
      });
    assert.equal([...t.missing].join(''), '', id);
    assert.ok(t.polys.length > 20, id);
  }
});

test('refuses unsafe G-code', () => {
  for (const bad of [
    'G90\nG1 Z1',
    'G90\nG1 X300 Y10',
    'G1 Z9\nG1 X10 Y10 E2',
    'M104 S200',
    'M109 S50',
    'G28',
    'G1 X10 Y10',
    'PAUSE',
    'SET_CAVITY_FAN SPEED=255',
  ])
    assert.throws(() => C.verify(bad), undefined, bad);
});

test('draws open strokes without joining their ends', () => {
  // Strokes with their end nearer than their start: they are drawn backwards, and must stay open
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    total = (ps) => ps.reduce((t, p) => t + C.len(p), 0);
  for (let sheet = 0; sheet < 50; sheet++) {
    const lines = Array.from({ length: 40 }, () => {
      let x = 20 + rnd() * 160,
        y = 20 + rnd() * 100,
        a = rnd() * 7;
      const p = [[x, y]];
      for (let i = 0; i < 20; i++) {
        a += rnd() - 0.5;
        x = Math.min(200, Math.max(10, x + 2 * Math.cos(a)));
        y = Math.min(138, Math.max(10, y + 2 * Math.sin(a)));
        p.push([x, y]);
      }
      return p;
    });
    const wanted = total(lines),
      drawn = total(C.plan(lines, A5, pen).strokes);
    assert.ok(Math.abs(drawn - wanted) < wanted * 0.004, `${drawn} mm drawn instead of ${wanted}`);
  }
});

test('switches the fans off at the end of every file', () => {
  const line = [
      [20, 20],
      [60, 20],
    ],
    off = ['M106 S0', 'M106 P2 S0', 'M106 P3 S0', 'SET_CAVITY_FAN SPEED=0'];
  for (const file of [C.G.prepare(), C.G.height(A5, pen), C.G.draw(A5, pen, [line])])
    assert.deepEqual(file.slice(-4), off);
});

for (const [name, sheet] of Object.entries(SHEETS))
  test('keeps the pen inside the bed: ' + name, () => {
    const big = [
        [
          [-50, -50],
          [400, 400],
        ],
        [
          [-50, 100],
          [400, 100],
        ],
      ],
      { strokes, cut } = C.plan(big, sheet, pen);
    assert.equal(cut, 2);
    C.verify(program(C.G.prepare()), true);
    C.verify(program(C.G.height(sheet, pen)));
    C.verify(program(C.G.frame(sheet, pen, C.bounds(strokes))));
    C.verify(program(C.G.draw(sheet, pen, strokes)));
  });

test('traces a picture in every mode', () => {
  const w = 300,
    h = 200,
    g = new Uint8Array(w * h).fill(240);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = Math.hypot(x - 90, y - 100);
      if (Math.abs(r - 50) < 2.5 || (Math.abs(y - 100) < 2.5 && x > 170 && x < 280)) g[y * w + x] = 20;
      else if (r < 30) g[y * w + x] = 120;
    }
  for (const mode of ['centerline', 'contours', 'tone', 'waves']) {
    const t = C.trace({ w, h, g }, { mode, thr: 0.3, levels: mode === 'contours' ? 1 : 3, gap: 0.8, min: 5 }, 0.5);
    assert.ok(t.length > 0, mode);
    assert.ok(
      t.every((p) => p.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]))),
      mode,
    );
  }
});

test('lifts the pen by the chosen height between strokes', () => {
  const lines = [
    [
      [20, 20],
      [60, 20],
    ],
    [
      [20, 60],
      [60, 60],
    ],
    [
      [20, 100],
      [60, 100],
    ],
  ];
  for (const lift of [3, 15, 30]) {
    const cfg = { ...pen, lift },
      { strokes } = C.plan(lines, A5, cfg);
    let z = null;
    const drawn = [],
      travelled = [];
    for (const l of C.G.draw(A5, cfg, strokes)) {
      const m = l.match(/ Z([\d.]+)/);
      if (m) z = +m[1];
      else if (/^G1 X/.test(l)) (l.endsWith('F' + pen.vd * 60) ? drawn : travelled).push(z);
    }
    assert.deepEqual(drawn, [5, 5, 5]);
    assert.equal(Math.min(...travelled), 5 + lift);
    C.verify(program(C.G.draw(A5, cfg, strokes)));
    C.verify(program(C.G.frame(A5, cfg, C.bounds(strokes))));
  }
});
