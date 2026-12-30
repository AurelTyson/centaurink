// Pen plotter core for the Elegoo Centauri Carbon 2: paths, text, hatching,
// image tracing, stroke ordering, G-code and zip. No DOM access here.
// Drawing space: millimetres on the sheet, origin top left, Y down.
// Machine space: millimetres on the bed, origin front left, Y to the back.
(function (root) {
  'use strict';
  const TAU = Math.PI * 2,
    hyp = Math.hypot;

  // ---------- SVG path data -> polylines ----------
  function flatten(d, tol = 0.1) {
    const out = [];
    let cur = null,
      x = 0,
      y = 0,
      sx = 0,
      sy = 0,
      px = 0,
      py = 0,
      last = '',
      i = 0;
    const ws = /[\s,]/,
      numRe = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
    const skip = () => {
      while (i < d.length && ws.test(d[i])) i++;
    };
    const num = () => {
      skip();
      numRe.lastIndex = i;
      const m = numRe.exec(d);
      if (!m) throw Error('path');
      i = numRe.lastIndex;
      return +m[0];
    };
    const flag = () => {
      skip();
      return +d[i++];
    };
    const more = () => {
      skip();
      return i < d.length && /[-+.\d]/.test(d[i]);
    };
    const start = () => {
      if (!cur) {
        cur = { p: [[x, y]], c: false };
        out.push(cur);
      }
    };
    const to = (a, b) => {
      start();
      cur.p.push([a, b]);
      x = a;
      y = b;
    };
    const cubic = (x1, y1, x2, y2, x3, y3) => {
      start();
      const x0 = x,
        y0 = y,
        dd = Math.max(hyp(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2), hyp(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3));
      const n = Math.min(200, Math.max(1, Math.ceil(Math.sqrt((0.75 * dd) / tol))));
      for (let k = 1; k <= n; k++) {
        const t = k / n,
          u = 1 - t,
          a = u * u * u,
          b = 3 * u * u * t,
          c = 3 * u * t * t,
          e = t * t * t;
        cur.p.push([a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3]);
      }
      x = x3;
      y = y3;
    };
    const arc = (rx, ry, rot, large, sweep, x2, y2) => {
      if (!rx || !ry) return to(x2, y2);
      start();
      rx = Math.abs(rx);
      ry = Math.abs(ry);
      const f = (rot * Math.PI) / 180,
        c = Math.cos(f),
        s = Math.sin(f),
        dx = (x - x2) / 2,
        dy = (y - y2) / 2,
        a = c * dx + s * dy,
        b = -s * dx + c * dy;
      const l = (a * a) / (rx * rx) + (b * b) / (ry * ry);
      if (l > 1) {
        rx *= Math.sqrt(l);
        ry *= Math.sqrt(l);
      }
      const q = Math.max(
          0,
          (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a || 1),
        ),
        k = (large === sweep ? -1 : 1) * Math.sqrt(q);
      const cx1 = (k * rx * b) / ry,
        cy1 = (-k * ry * a) / rx,
        cx = c * cx1 - s * cy1 + (x + x2) / 2,
        cy = s * cx1 + c * cy1 + (y + y2) / 2;
      const t1 = Math.atan2((b - cy1) / ry, (a - cx1) / rx);
      let dt = Math.atan2((-b - cy1) / ry, (-a - cx1) / rx) - t1;
      if (sweep && dt < 0) dt += TAU;
      if (!sweep && dt > 0) dt -= TAU;
      const n = Math.min(
        400,
        Math.max(2, Math.ceil(Math.abs(dt) / (2 * Math.acos(Math.max(0, 1 - tol / Math.max(rx, ry, tol)))) || 2)),
      );
      for (let j = 1; j <= n; j++) {
        const t = t1 + (dt * j) / n;
        cur.p.push([
          cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s,
          cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c,
        ]);
      }
      x = x2;
      y = y2;
    };
    let cmd = '';
    while ((skip(), i < d.length)) {
      if (/[A-Za-z]/.test(d[i])) cmd = d[i++];
      else if (!cmd || !more()) break;
      const r = cmd === cmd.toLowerCase(),
        C = cmd.toUpperCase(),
        ox = r ? x : 0,
        oy = r ? y : 0;
      if (C === 'Z') {
        if (cur) {
          cur.c = true;
          const a = cur.p[0],
            b = cur.p[cur.p.length - 1];
          if (hyp(a[0] - b[0], a[1] - b[1]) > 1e-9) cur.p.push([a[0], a[1]]);
        }
        x = sx;
        y = sy;
        cur = null;
        last = 'Z';
        cmd = '';
        continue;
      }
      if (C === 'M') {
        x = ox + num();
        y = oy + num();
        sx = x;
        sy = y;
        cur = null;
        cmd = r ? 'l' : 'L';
      } else if (C === 'L') {
        const a = ox + num(),
          b = oy + num();
        to(a, b);
      } else if (C === 'H') to(ox + num(), y);
      else if (C === 'V') to(x, oy + num());
      else if (C === 'C' || C === 'S') {
        let x1, y1;
        if (C === 'C') {
          x1 = ox + num();
          y1 = oy + num();
        } else if (last === 'C' || last === 'S') {
          x1 = 2 * x - px;
          y1 = 2 * y - py;
        } else {
          x1 = x;
          y1 = y;
        }
        const x2 = ox + num(),
          y2 = oy + num(),
          a = ox + num(),
          b = oy + num();
        cubic(x1, y1, x2, y2, a, b);
        px = x2;
        py = y2;
      } else if (C === 'Q' || C === 'T') {
        let qx, qy;
        if (C === 'Q') {
          qx = ox + num();
          qy = oy + num();
        } else if (last === 'Q' || last === 'T') {
          qx = 2 * x - px;
          qy = 2 * y - py;
        } else {
          qx = x;
          qy = y;
        }
        const a = ox + num(),
          b = oy + num(),
          x0 = x,
          y0 = y;
        cubic(x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), a + (2 / 3) * (qx - a), b + (2 / 3) * (qy - b), a, b);
        px = qx;
        py = qy;
      } else if (C === 'A') {
        const rx = num(),
          ry = num(),
          rot = num(),
          la = flag(),
          sw = flag(),
          a = ox + num(),
          b = oy + num();
        arc(rx, ry, rot, la, sw, a, b);
      } else break;
      last = C;
    }
    return out.filter((s) => s.p.length > 1);
  }

  // SVG transform attribute -> [a b c d e f]
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  function matrix(t) {
    let m = [1, 0, 0, 1, 0, 0];
    for (const [, f, a] of (t || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
      const v = (a.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number),
        r = ((v[0] || 0) * Math.PI) / 180;
      if (f === 'matrix' && v.length === 6) m = mul(m, v);
      else if (f === 'translate') m = mul(m, [1, 0, 0, 1, v[0] || 0, v[1] || 0]);
      else if (f === 'scale') m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
      else if (f === 'rotate') {
        const c = Math.cos(r),
          s = Math.sin(r),
          x = v[1] || 0,
          y = v[2] || 0;
        m = mul(m, [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]);
      } else if (f === 'skewX') m = mul(m, [1, 0, Math.tan(r), 1, 0, 0]);
      else if (f === 'skewY') m = mul(m, [1, Math.tan(r), 0, 1, 0, 0]);
    }
    return m;
  }

  // ---------- helpers on polylines ----------
  const len = (p) => {
    let s = 0;
    for (let i = 1; i < p.length; i++) s += hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    return s;
  };
  function bounds(ps) {
    let a = 1e9,
      b = 1e9,
      c = -1e9,
      d = -1e9;
    for (const p of ps)
      for (const q of p) {
        if (q[0] < a) a = q[0];
        if (q[0] > c) c = q[0];
        if (q[1] < b) b = q[1];
        if (q[1] > d) d = q[1];
      }
    return a > c ? null : [a, b, c, d];
  }
  function simplify(p, tol) {
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length),
      st = [[0, p.length - 1]];
    keep[0] = keep[p.length - 1] = 1;
    while (st.length) {
      const [a, b] = st.pop();
      if (b - a < 2) continue;
      const A = p[a],
        B = p[b],
        dx = B[0] - A[0],
        dy = B[1] - A[1],
        L = dx * dx + dy * dy;
      let m = -1,
        w = tol * tol;
      for (let i = a + 1; i < b; i++) {
        const t = L ? Math.max(0, Math.min(1, ((p[i][0] - A[0]) * dx + (p[i][1] - A[1]) * dy) / L)) : 0,
          u = p[i][0] - A[0] - t * dx,
          v = p[i][1] - A[1] - t * dy,
          e = u * u + v * v;
        if (e > w) {
          w = e;
          m = i;
        }
      }
      if (m > 0) {
        keep[m] = 1;
        st.push([a, m], [m, b]);
      }
    }
    return p.filter((_, i) => keep[i]);
  }
  function smooth(p, n = 2) {
    const closed = p.length > 3 && hyp(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6;
    for (let k = 0; k < n; k++) {
      const q = p.map((c, i) => {
        let a = p[i - 1],
          b = p[i + 1];
        if (!a || !b) {
          if (!closed) return c;
          a = p[p.length - 2];
          b = p[1];
        }
        return [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4];
      });
      p = q;
    }
    return p;
  }

  // ---------- polygons: union, inset, hatching ----------
  const CS = 1000;
  const toC = (ps) => ps.map((p) => p.map((q) => ({ X: Math.round(q[0] * CS), Y: Math.round(q[1] * CS) })));
  const fromC = (ps) =>
    ps
      .map((p) => {
        const r = p.map((q) => [q.X / CS, q.Y / CS]);
        if (r.length) r.push([r[0][0], r[0][1]]);
        return r;
      })
      .filter((p) => p.length > 3);
  function union(ps, rule = 'nonzero') {
    const L = root.ClipperLib;
    if (!L || !ps.length) return ps;
    const c = new L.Clipper(),
      o = new L.Paths(),
      f = rule === 'evenodd' ? L.PolyFillType.pftEvenOdd : L.PolyFillType.pftNonZero;
    c.AddPaths(toC(ps), L.PolyType.ptSubject, true);
    c.Execute(L.ClipType.ctUnion, o, f, f);
    return fromC(o);
  }
  function inset(ps, d) {
    const L = root.ClipperLib;
    if (!L || !d || !ps.length) return ps;
    const c = new L.ClipperOffset(2, 25),
      o = new L.Paths();
    c.AddPaths(toC(ps), L.JoinType.jtRound, L.EndType.etClosedPolygon);
    c.Execute(o, -d * CS);
    return fromC(o);
  }
  // Zigzag hatch of closed polygons (even-odd), linked where neighbours touch
  function hatch(polys, gap, deg) {
    const f = (-deg * Math.PI) / 180,
      c = Math.cos(f),
      s = Math.sin(f),
      R = polys.map((p) => p.map((q) => [q[0] * c - q[1] * s, q[0] * s + q[1] * c])),
      b = bounds(R);
    if (!b || gap < 0.05) return [];
    const rows = new Map(),
      y0 = Math.floor(b[1] / gap) + 0.5;
    for (const p of R)
      for (let i = 1; i < p.length; i++) {
        let [x1, y1] = p[i - 1],
          [x2, y2] = p[i];
        if (y1 === y2) continue;
        if (y1 > y2) [x1, y1, x2, y2] = [x2, y2, x1, y1];
        for (let k = Math.ceil(y1 / gap - y0); (k + y0) * gap < y2; k++) {
          const y = (k + y0) * gap;
          if (y < y1) continue;
          if (!rows.has(k)) rows.set(k, []);
          rows.get(k).push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
        }
      }
    const done = [];
    let open = [];
    for (const k of [...rows.keys()].sort((a, b) => a - b)) {
      const y = (k + y0) * gap,
        xs = rows.get(k).sort((a, b) => a - b),
        next = [];
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = xs[i],
          e = xs[i + 1];
        if (e - a < gap * 0.15) continue;
        const j = open.findIndex((o) => o.k === k - 1 && Math.abs((o.r ? e : a) - o.x) < gap * 1.6);
        let o;
        if (j >= 0) {
          o = open.splice(j, 1)[0];
          o.r ? o.p.push([e, y], [a, y]) : o.p.push([a, y], [e, y]);
          o.r = !o.r;
        } else {
          o = {
            p: [
              [a, y],
              [e, y],
            ],
            r: true,
          };
          done.push(o.p);
        }
        o.k = k;
        o.x = o.r ? e : a;
        next.push(o);
      }
      open = next;
    }
    return done.map((p) => p.map((q) => [q[0] * c + q[1] * s, -q[0] * s + q[1] * c]));
  }

  // ---------- text ----------
  // Rounds the facets of polyline letters and keeps their real corners. big: length of a "long" segment
  function rounded(p, big) {
    const n = p.length - 1;
    if (n < 2) return p;
    const closed = hyp(p[0][0] - p[n][0], p[0][1] - p[n][1]) < 1e-6,
      L = [],
      T = [];
    for (let i = 0; i < n; i++) L.push(hyp(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1e-9);
    for (let i = 0; i <= n; i++) {
      let a = i - 1,
        b = i;
      if (a < 0 || b >= n) {
        if (!closed) {
          T.push(null);
          continue;
        }
        a = n - 1;
        b = 0;
      }
      const u = [(p[a + 1][0] - p[a][0]) / L[a], (p[a + 1][1] - p[a][1]) / L[a]],
        v = [(p[b + 1][0] - p[b][0]) / L[b], (p[b + 1][1] - p[b][1]) / L[b]],
        c = u[0] * v[0] + u[1] * v[1];
      if (c < 0.42 || (L[a] > big && L[b] > big && c < 0.97)) {
        T.push(null);
        continue;
      }
      const x = u[0] * L[a] + v[0] * L[b],
        y = u[1] * L[a] + v[1] * L[b],
        m = hyp(x, y) || 1;
      T.push([x / m, y / m]);
    }
    const out = [p[0]];
    for (let i = 0; i < n; i++) {
      const A = p[i],
        B = p[i + 1],
        d = [(B[0] - A[0]) / L[i], (B[1] - A[1]) / L[i]];
      if (!T[i] && !T[i + 1]) {
        out.push(B);
        continue;
      }
      const near = Math.min(L[i], 2 * Math.min(L[i - 1] ?? L[i], L[i + 1] ?? L[i])),
        t0 = T[i] || d,
        t1 = T[i + 1] || d,
        k = Math.min(10, Math.max(3, Math.ceil(Math.sqrt(L[i] * 8))));
      for (let j = 1; j <= k; j++) {
        const t = j / k,
          t2 = t * t,
          t3 = t2 * t,
          a = 2 * t3 - 3 * t2 + 1,
          b = (t3 - 2 * t2 + t) * near,
          c = 3 * t2 - 2 * t3,
          e = (t3 - t2) * near;
        out.push([a * A[0] + b * t0[0] + c * B[0] + e * t1[0], a * A[1] + b * t0[1] + c * B[1] + e * t1[1]]);
      }
    }
    return out;
  }
  const isPoly = (f) =>
    (f.poly ??=
      f.kind === 'stroke' && !/[CcQqSsTtAa]/.test([...'aeosSOCJ'].map((c) => f.glyphs[c]?.[1] || '').join('')));
  const ALT = {
    œ: 'oe',
    Œ: 'OE',
    æ: 'ae',
    Æ: 'AE',
    '\u00a0': ' ',
    '\u202f': ' ',
    '’': "'",
    '–': '-',
    '—': '-',
    '…': '...',
    Ÿ: 'Y',
    '\t': '  ',
  };
  // size: height of capitals in mm. mode: line | fill | both (outline fonts only)
  function text(font, o) {
    const k = o.size / font.cap,
      lh = (o.size / 0.7) * (o.line || 1.2),
      tr = (o.track || 0) * o.size,
      G = font.glyphs,
      missing = new Set(),
      lines = [];
    String(o.text)
      .split('\n')
      .forEach((t, row) => {
        const cs = [...t].flatMap((c) =>
          G[c] ? [c] : ALT[c] ? [...ALT[c]].filter((x) => G[x]) : (missing.add(c), []),
        );
        let x = 0;
        const P = [];
        cs.forEach((c, i) => {
          const g = G[c];
          if (i && font.kern) x += (font.kern[cs[i - 1] + c] || 0) * k;
          if (g[1])
            for (const off of g[2] || [0])
              for (const s of flatten(g[1], 0.03 / k))
                P.push(s.p.map((q) => [x + (q[0] + off) * k, row * lh - q[1] * k]));
          x += g[0] * k + tr;
        });
        lines.push({ P, w: x - tr });
      });
    const W = Math.max(...lines.map((l) => l.w), 0),
      f = o.align === 'left' ? 0 : o.align === 'right' ? 1 : 0.5;
    let ps = [];
    for (const l of lines) {
      const dx = (W - l.w) * f;
      for (const p of l.P) ps.push(p.map((q) => [q[0] + dx, q[1]]));
    }
    if (font.kind === 'outline') ps = shape(ps, o);
    else if (o.round !== false && isPoly(font)) ps = ps.map((p) => rounded(p, o.size * 0.3));
    return { polys: ps, missing: [...missing] };
  }
  // Closed shapes drawn as outline, hatching or both
  function shape(closed, o, rule) {
    const u = union(closed, rule),
      out = [],
      gap = o.gap || 0.6;
    if (o.mode !== 'fill') out.push(...u);
    if (o.mode === 'fill' || o.mode === 'both')
      out.push(...hatch(inset(u, o.mode === 'both' ? gap * 0.6 : gap * 0.15), gap, o.angle ?? 45));
    return out;
  }

  // ---------- ready-made shapes, in a unit box (-.5 to .5) ----------
  const ring = (n, f) => Array.from({ length: n + 1 }, (_, i) => f((i / n) * TAU));
  function fitUnit(ps) {
    const b = bounds(ps),
      w = b[2] - b[0] || 1,
      h = b[3] - b[1] || 1;
    return { ps: ps.map((p) => p.map((q) => [(q[0] - b[0]) / w - 0.5, (q[1] - b[1]) / h - 0.5])), ratio: h / w };
  }
  const SHAPES = {
    rect: [
      'Rectangle',
      () => [
        [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
          [-0.5, -0.5],
        ],
      ],
    ],
    ellipse: ['Circle or ellipse', () => [ring(96, (t) => [Math.cos(t), Math.sin(t)])]],
    star: [
      'Star',
      () => [
        Array.from({ length: 11 }, (_, i) => {
          const r = i % 2 ? 0.4 : 1,
            t = (i * Math.PI) / 5 - Math.PI / 2;
          return [r * Math.cos(t), r * Math.sin(t)];
        }),
      ],
    ],
    heart: [
      'Heart',
      () => [
        ring(120, (t) => [
          16 * Math.sin(t) ** 3,
          -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
        ]),
      ],
    ],
    flake: [
      'Snowflake',
      () => {
        const o = [];
        for (let k = 0; k < 6; k++) {
          const a = (k * TAU) / 6,
            r = (p) => p.map(([x, y]) => [x * Math.sin(a) + y * Math.cos(a), -x * Math.cos(a) + y * Math.sin(a)]);
          o.push(
            r([
              [0, 0],
              [1, 0],
            ]),
            r([
              [0.52, 0.28],
              [0.36, 0],
              [0.52, -0.28],
            ]),
            r([
              [0.8, 0.2],
              [0.68, 0],
              [0.8, -0.2],
            ]),
            r([
              [0.2, 0.115],
              [0.2, -0.115],
            ]),
          );
        }
        return o;
      },
    ],
    spiro: [
      'Spirograph',
      () => [
        ring(1800, (t) => {
          t *= 5;
          return [41 * Math.cos(t) + 21 * Math.cos(2.6 * t), 41 * Math.sin(t) - 21 * Math.sin(2.6 * t)];
        }),
      ],
    ],
    spiral: [
      'Spiral',
      () => [
        Array.from({ length: 1001 }, (_, i) => {
          const t = (i / 1000) * TAU * 9;
          return [t * Math.cos(t), t * Math.sin(t)];
        }),
      ],
    ],
  };
  const unitShape = (k) => fitUnit(SHAPES[k][1]());

  // ---------- image tracing. im = {w,h,g} with g: 0 black .. 255 white ----------
  function blur(g, w, h, r) {
    if (r < 1) return Float32Array.from(g);
    let a = Float32Array.from(g),
      b = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) {
        let s = 0,
          n = 0;
        for (let x = -r; x < w; x++) {
          if (x + r < w) {
            s += a[y * w + x + r];
            n++;
          }
          if (x - r - 1 >= 0) {
            s -= a[y * w + x - r - 1];
            n--;
          }
          if (x >= 0) b[y * w + x] = s / n;
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0,
          n = 0;
        for (let y = -r; y < h; y++) {
          if (y + r < h) {
            s += b[(y + r) * w + x];
            n++;
          }
          if (y - r - 1 >= 0) {
            s -= b[(y - r - 1) * w + x];
            n--;
          }
          if (y >= 0) a[y * w + x] = s / n;
        }
      }
    }
    return a;
  }
  // Darkness 0..1 with automatic contrast
  function dark(im, invert) {
    const H = new Uint32Array(256),
      { g, m } = im;
    let n = 0;
    for (let i = 0; i < g.length; i++)
      if (!m || m[i] > 127) {
        H[g[i]]++;
        n++;
      }
    let lo = 0,
      hi = 255,
      s = 0;
    while (s + H[lo] < n * 0.01 && lo < 254) s += H[lo++];
    s = 0;
    while (s + H[hi] < n * 0.02 && hi > lo + 1) s += H[hi--];
    return Float32Array.from(g, (v, i) => {
      const t = Math.max(0, Math.min(1, (hi - v) / (hi - lo)));
      return (invert ? 1 - t : t) * (m ? Math.max(0, Math.min(1, (m[i] - 90) / 80)) : 1);
    });
  }
  // Guo-Hall thinning: unlike Zhang-Suen it does not erase two pixel wide diagonals
  function thin(b, w, h) {
    const kill = [];
    let ch = true,
      on = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (b[y * w + x]) on.push(y * w + x);
    while (ch) {
      ch = false;
      for (let st = 0; st < 2; st++) {
        kill.length = 0;
        for (const i of on) {
          const p2 = b[i - w],
            p3 = b[i - w + 1],
            p4 = b[i + 1],
            p5 = b[i + w + 1],
            p6 = b[i + w],
            p7 = b[i + w - 1],
            p8 = b[i - 1],
            p9 = b[i - w - 1];
          const c = (!p2 & (p3 | p4)) + (!p4 & (p5 | p6)) + (!p6 & (p7 | p8)) + (!p8 & (p9 | p2));
          if (c !== 1) continue;
          const n = Math.min(
            (p9 | p2) + (p3 | p4) + (p5 | p6) + (p7 | p8),
            (p2 | p3) + (p4 | p5) + (p6 | p7) + (p8 | p9),
          );
          if (n < 2 || n > 3) continue;
          if (st ? (p2 | p3 | !p5) & p4 : (p6 | p7 | !p9) & p8) continue;
          kill.push(i);
        }
        if (kill.length) {
          ch = true;
          for (const i of kill) b[i] = 0;
          on = on.filter((i) => b[i]);
        }
      }
    }
    return b;
  }
  // Distance of each inside pixel to the edge
  function depth(b, w, h) {
    const D = Float32Array.from(b, (v) => (v ? 1e6 : 0)),
      q = Math.SQRT2;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - w] + 1, D[i - w - 1] + q, D[i - w + 1] + q);
      }
    for (let y = h - 2; y > 0; y--)
      for (let x = w - 2; x > 0; x--) {
        const i = y * w + x;
        if (D[i]) D[i] = Math.min(D[i], D[i + 1] + 1, D[i + w] + 1, D[i + w + 1] + q, D[i + w - 1] + q);
      }
    return D;
  }
  // Centre line of a binary picture. o.text: clean the skeleton for letters
  function skeleton(b, w, h, o) {
    const full = b.slice(),
      R = o.text ? depth(full, w, h) : null;
    thin(b, w, h);
    const out = [],
      tips = new Set(),
      P = (i) => [(i % w) + 0.5, ((i / w) | 0) + 0.5];
    // A small filled blob (an eye, the dot of an i) leaves almost no skeleton: draw it as small rings
    const dot = (i) => {
      let r = 0;
      while (r < 90 && [1, -1, w, -w].every((d) => full[i + d * (r + 1)])) r++;
      if (r * 2 < (o.min || 5) / 2) return;
      const [x, y] = P(i);
      for (let q = r * 0.75; q > 0.4; q -= o.step || 1.6)
        out.push(ring(16, (t) => [x + q * Math.cos(t), y + q * Math.sin(t)]));
    };
    const nb = (i) => {
      const r = [],
        u = b[i - w],
        d = b[i + w],
        l = b[i - 1],
        e = b[i + 1];
      if (u) r.push(i - w);
      if (e) r.push(i + 1);
      if (d) r.push(i + w);
      if (l) r.push(i - 1);
      if (b[i - w + 1] && !u && !e) r.push(i - w + 1);
      if (b[i + w + 1] && !d && !e) r.push(i + w + 1);
      if (b[i + w - 1] && !d && !l) r.push(i + w - 1);
      if (b[i - w - 1] && !u && !l) r.push(i - w - 1);
      return r;
    };
    const seen = new Set(),
      K = w * h,
      key = (a, c) => (a < c ? a * K + c : c * K + a),
      spur = Math.max(4, o.min || 5),
      raw = [];
    const walk = (a, c) => {
      const p = [a, c];
      seen.add(key(a, c));
      let pr = a,
        cu = c;
      for (;;) {
        const n = nb(cu);
        if (n.length !== 2) break;
        const nx = n[0] === pr ? n[1] : n[0];
        if (seen.has(key(cu, nx))) break;
        seen.add(key(cu, nx));
        p.push(nx);
        pr = cu;
        cu = nx;
      }
      return p;
    };
    const add = (p, a, z) => {
      const free = (a === 1) + (z === 1);
      if (R) {
        const e = a === 1 ? p[p.length - 1] : p[0],
          thick = R[p[p.length >> 1]];
        if (free === 1 && p.length < R[e] * 0.85 + 1) return;
        if (free === 2 && p.length < thick * 0.8 + 3) return dot(p[p.length >> 1]);
        if (a === 1) tips.add(p[0]);
        if (z === 1) tips.add(p[p.length - 1]);
      } else if (p.length < spur) {
        if (free === 2) dot(p[p.length >> 1]);
        return;
      }
      raw.push(p);
    };
    for (let i = w; i < K - w; i++)
      if (b[i]) {
        const n = nb(i);
        if (!n.length) dot(i);
        if (n.length !== 2)
          for (const c of n)
            if (!seen.has(key(i, c))) {
              const p = walk(i, c);
              add(p, n.length, nb(p[p.length - 1]).length);
            }
      }
    for (let i = w; i < K - w; i++)
      if (b[i]) {
        const n = nb(i);
        if (n.length === 2 && !seen.has(key(i, n[0]))) add(walk(i, n[0]), 2, 2);
      }
    if (!R) return [...out, ...raw.map((p) => smooth(p.map(P), 3))];
    const at = (q) => (q[1] | 0) * w + (q[0] | 0);
    // Join branches that go straight on, smooth, then push the free ends back to the edge of the letter
    for (let p of merge(
      raw.map((p) => p.map(P)),
      1.6,
    )) {
      if (p.length < 3) continue;
      const ends = [p[0], p[p.length - 1]].map((q) => (tips.has(at(q)) ? R[at(q)] : 0)),
        r = R[at(p[p.length >> 1])] || 2;
      p = smooth(p, Math.round(Math.min(26, Math.max(6, r * 1.6))));
      ends.forEach((e, k) => {
        if (!e) return;
        const n = p.length,
          m = Math.min(n - 1, Math.ceil(e * 1.5) + 3),
          a = p[k ? n - 1 : 0],
          c = p[k ? n - 1 - m : m],
          L = hyp(a[0] - c[0], a[1] - c[1]) || 1,
          q = [a[0] + ((a[0] - c[0]) / L) * e * 0.7, a[1] + ((a[1] - c[1]) / L) * e * 0.7];
        k ? p.push(q) : p.unshift(q);
      });
      out.push(simplify(p, 0.12));
    }
    return out;
  }
  function centerline(im, o) {
    const { w, h } = im,
      D = dark(im, o.invert),
      M = blur(D, w, h, Math.max(4, Math.round(Math.max(w, h) / 14))),
      S = blur(D, w, h, 1),
      b = new Uint8Array(w * h),
      th = 0.04 + o.thr * 0.5;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        b[i] = S[i] - M[i] > th || S[i] > 0.5 + th ? 1 : 0;
      }
    return skeleton(b, w, h, o);
  }
  // Pen strokes from a line map. im: {w,h,g grey, e line strength 0..255, m subject 0..255 or null}, o.detail 0..1
  function sketch(im, o, px) {
    const { w, h, m } = im,
      K = w * h,
      E = new Float32Array(K),
      hi = 0.62 - o.detail * 0.5,
      lo = hi * 0.45,
      edge = Math.max(2, Math.round(Math.max(w, h) * 0.008)),
      near = m && grow(m, w, h, edge);
    for (let i = 0; i < K; i++) {
      const v = (im.e[i] / 255 - 0.5) * 2,
        x = i % w,
        y = (i / w) | 0;
      E[i] = v > 0 && x > 3 && y > 3 && x < w - 4 && y < h - 4 && (!near || near[i] > 110) ? v : 0;
    }
    // Keep weak lines only where they continue a strong one
    const b = new Uint8Array(K),
      st = [];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (E[i] > hi) {
          b[i] = 1;
          st.push(i);
        }
      }
    while (st.length) {
      const i = st.pop(),
        x = i % w,
        y = (i / w) | 0;
      for (const d of [1, -1, w, -w, w + 1, w - 1, 1 - w, -1 - w]) {
        const j = i + d,
          X = j % w;
        if (!b[j] && E[j] > lo && X > 0 && X < w - 1 && j > w && j < K - w && Math.abs(X - x) < 2) {
          b[j] = 1;
          st.push(j);
        }
      }
    }
    const raw = branches(b, w, h),
      at = (q) => E[(q[1] | 0) * w + (q[0] | 0)];
    // Move each point to the middle of its line, then join, drop the crumbs and smooth
    const mid = (q) => {
      let s = 0,
        a = 0,
        c = 0;
      const X = q[0] | 0,
        Y = q[1] | 0;
      for (let y = -1; y < 2; y++)
        for (let x = -1; x < 2; x++) {
          const v = E[(Y + y) * w + X + x] || 0;
          s += v;
          a += v * (X + x + 0.5);
          c += v * (Y + y + 0.5);
        }
      return s ? [a / s, c / s] : q;
    };
    let ps = merge(
      raw.map((p) => p.map(mid)),
      2.2,
    );
    ps = bridge(ps, Math.max(4, o.min * 0.7));
    const min = o.min || 8,
      out = [];
    for (const p of ps) {
      const L = len(p);
      let s = 0;
      for (const q of p) s += at(q);
      if (L < min || L * (s / p.length) < min * hi * 1.1) continue;
      out.push(simplify(smooth(p, 7), 0.18));
    }
    if (o.shade) out.push(...tone({ w, h, g: im.g, m }, { ...o, levels: o.shade, soft: 1 }, px));
    return out;
  }
  // Largest value in a square neighbourhood
  function grow(m, w, h, r) {
    const a = new Uint8Array(m.length),
      b = new Uint8Array(m.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = Math.max(v, m[y * w + k]);
        a[y * w + x] = v;
      }
    for (let x = 0; x < w; x++)
      for (let y = 0; y < h; y++) {
        let v = 0;
        for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = Math.max(v, a[k * w + x]);
        b[y * w + x] = v;
      }
    return b;
  }
  // Skeleton of a binary picture as raw branches, without the short side twigs
  function branches(b, w, h) {
    thin(b, w, h);
    const K = w * h,
      seen = new Set(),
      key = (a, c) => (a < c ? a * K + c : c * K + a),
      out = [];
    const nb = (i) => {
      const r = [],
        u = b[i - w],
        d = b[i + w],
        l = b[i - 1],
        e = b[i + 1];
      if (u) r.push(i - w);
      if (e) r.push(i + 1);
      if (d) r.push(i + w);
      if (l) r.push(i - 1);
      if (b[i - w + 1] && !u && !e) r.push(i - w + 1);
      if (b[i + w + 1] && !d && !e) r.push(i + w + 1);
      if (b[i + w - 1] && !d && !l) r.push(i + w - 1);
      if (b[i - w - 1] && !u && !l) r.push(i - w - 1);
      return r;
    };
    const walk = (a, c) => {
        const p = [a, c];
        seen.add(key(a, c));
        let pr = a,
          cu = c;
        for (;;) {
          const n = nb(cu);
          if (n.length !== 2) break;
          const nx = n[0] === pr ? n[1] : n[0];
          if (seen.has(key(cu, nx))) break;
          seen.add(key(cu, nx));
          p.push(nx);
          pr = cu;
          cu = nx;
        }
        return p;
      },
      pt = (p) => p.map((i) => [(i % w) + 0.5, ((i / w) | 0) + 0.5]);
    for (let i = w; i < K - w; i++)
      if (b[i]) {
        const n = nb(i);
        if (n.length !== 2)
          for (const c of n)
            if (!seen.has(key(i, c))) {
              const p = walk(i, c),
                z = nb(p[p.length - 1]).length;
              if (p.length < 5 && (n.length === 1) !== (z === 1)) continue;
              out.push(pt(p));
            }
      }
    for (let i = w; i < K - w; i++)
      if (b[i]) {
        const n = nb(i);
        if (n.length === 2 && !seen.has(key(i, n[0]))) out.push(pt(walk(i, n[0])));
      }
    return out;
  }
  // Joins ends that face each other across a small gap
  function bridge(ps, gap) {
    const dir = (p, e) => {
        const n = p.length,
          q = p[e ? n - 1 : 0],
          r = p[e ? Math.max(0, n - 7) : Math.min(n - 1, 6)],
          L = hyp(q[0] - r[0], q[1] - r[1]) || 1;
        return [(q[0] - r[0]) / L, (q[1] - r[1]) / L];
      },
      cand = [],
      ends = [];
    ps.forEach((p, i) => {
      if (p.length > 3) for (const e of [0, 1]) ends.push({ i, e, q: p[e ? p.length - 1 : 0], d: dir(p, e) });
    });
    const G = new Map(),
      k = (q) => Math.floor(q[0] / gap) + ',' + Math.floor(q[1] / gap);
    ends.forEach((a, n) => {
      (G.get(k(a.q)) || G.set(k(a.q), []).get(k(a.q))).push(n);
    });
    ends.forEach((a, n) => {
      const X = Math.floor(a.q[0] / gap),
        Y = Math.floor(a.q[1] / gap);
      for (let x = -1; x < 2; x++)
        for (let y = -1; y < 2; y++)
          for (const m of G.get(X + x + ',' + (Y + y)) || []) {
            if (m <= n) continue;
            const b = ends[m];
            if (b.i === a.i && ps[a.i].length < 12) continue;
            const D = hyp(b.q[0] - a.q[0], b.q[1] - a.q[1]);
            if (D > gap) continue;
            const u = D > 0.5 ? [(b.q[0] - a.q[0]) / D, (b.q[1] - a.q[1]) / D] : a.d,
              s = a.d[0] * u[0] + a.d[1] * u[1],
              t = -(b.d[0] * u[0] + b.d[1] * u[1]);
            if (s < 0.6 || t < 0.6) continue;
            cand.push([D * (3 - s - t), n, m]);
          }
    });
    cand.sort((a, b) => a[0] - b[0]);
    const used = new Set(),
      link = new Map();
    for (const [, n, m] of cand) {
      if (used.has(n) || used.has(m)) continue;
      used.add(n);
      used.add(m);
      link.set(ends[n].i * 2 + ends[n].e, ends[m]);
      link.set(ends[m].i * 2 + ends[m].e, ends[n]);
    }
    const done = new Uint8Array(ps.length),
      out = [];
    const run = (i, e) => {
      let q = [],
        at = i,
        side = e;
      for (;;) {
        done[at] = 1;
        q = q.concat(side ? ps[at] : ps[at].slice().reverse());
        const l = link.get(at * 2 + side);
        if (!l || done[l.i]) {
          if (l && l.i === i && l.e !== e) q.push(q[0]);
          break;
        }
        at = l.i;
        side = l.e ? 0 : 1;
      }
      return q;
    };
    ps.forEach((p, i) => {
      if (done[i]) return;
      const a = link.has(i * 2),
        b = link.has(i * 2 + 1);
      if (!a) out.push(run(i, 1));
      else if (!b) out.push(run(i, 0));
    });
    ps.forEach((p, i) => {
      if (!done[i]) out.push(run(i, 1));
    });
    return out;
  }
  // Closed lines where D crosses the level v (marching squares)
  function isoline(D, w, h, v) {
    const seg = new Map(),
      out = [],
      val = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]),
      put = (a, c) => {
        seg.set(a[2], [a, c]);
      };
    for (let y = -1; y < h; y++)
      for (let x = -1; x < w; x++) {
        const a = val(x, y),
          b = val(x + 1, y),
          c = val(x + 1, y + 1),
          d = val(x, y + 1),
          m = (a > v) | ((b > v) << 1) | ((c > v) << 2) | ((d > v) << 3);
        if (!m || m === 15) continue;
        const f = (p, q) => (v - p) / (q - p),
          T = () => [x + f(a, b), y, `h${x},${y}`],
          R = () => [x + 1, y + f(b, c), `v${x + 1},${y}`],
          B = () => [x + f(d, c), y + 1, `h${x},${y + 1}`],
          L = () => [x, y + f(a, d), `v${x},${y}`];
        switch (m) {
          case 1:
            put(L(), T());
            break;
          case 2:
            put(T(), R());
            break;
          case 3:
            put(L(), R());
            break;
          case 4:
            put(R(), B());
            break;
          case 5:
            put(L(), T());
            put(R(), B());
            break;
          case 6:
            put(T(), B());
            break;
          case 7:
            put(L(), B());
            break;
          case 8:
            put(B(), L());
            break;
          case 9:
            put(B(), T());
            break;
          case 10:
            put(T(), R());
            put(B(), L());
            break;
          case 11:
            put(B(), R());
            break;
          case 12:
            put(R(), L());
            break;
          case 13:
            put(R(), T());
            break;
          case 14:
            put(T(), L());
            break;
        }
      }
    while (seg.size) {
      const [k0, s0] = seg.entries().next().value,
        p = [s0[0].slice(0, 2)];
      let s = s0,
        k = k0;
      while (s) {
        seg.delete(k);
        p.push(s[1].slice(0, 2));
        k = s[1][2];
        s = seg.get(k);
      }
      out.push(p.map((q) => [q[0] + 0.5, q[1] + 0.5]));
    }
    return out;
  }
  function contours(im, o) {
    const { w, h } = im,
      D = blur(dark(im, o.invert), w, h, 1),
      out = [],
      n = o.levels || 2;
    for (let l = 1; l <= n; l++)
      for (const p of isoline(D, w, h, n === 1 ? 0.15 + o.thr * 0.7 : (l / (n + 1)) * (0.6 + o.thr * 0.8)))
        if (len(p) > (o.min || 5) * 1.5) out.push(smooth(p, 1));
    return out;
  }
  // Letters drawn by the browser, a: opacity 0..255. Gives their centre line or their closed outlines, in pixels
  function letters({ w, h, a }, center, step) {
    if (center)
      return skeleton(
        Uint8Array.from(a, (v) => (v > 127 ? 1 : 0)),
        w,
        h,
        { text: true, min: 4, step },
      );
    return isoline(a, w, h, 127.5)
      .filter((p) => len(p) > 6)
      .map((p) => simplify(p, 0.07));
  }
  // Tone by up to four crossed hatch directions. px = millimetres per pixel
  function tone(im, o, px) {
    const { w, h } = im,
      g = Math.max(0.8, o.gap / px),
      D = blur(dark(im, o.invert), w, h, Math.max(1, Math.round(g * 0.45))),
      out = [],
      A = [45, -45, 0, 90],
      n = o.levels || 3;
    let cut = null;
    if (o.soft) {
      const V = [];
      for (let i = 0; i < D.length; i += 3) if (!im.m || im.m[i] > 127) V.push(D[i]);
      V.sort((a, b) => a - b);
      cut = [0.36, 0.14, 0.05].map((c, l) =>
        Math.max(0.34 + 0.16 * l, V[Math.floor(V.length * (1 - c * (0.55 + n * 0.22)))] || 1),
      );
    }
    for (let l = 0; l < n; l++) {
      const v = cut ? cut[l] : ((l + 0.6) / (n + 0.4)) * (0.5 + o.thr),
        f = (A[l] * Math.PI) / 180,
        c = Math.cos(f),
        s = Math.sin(f),
        R = hyp(w, h) / 2;
      let flip = false;
      for (let t = -R; t < R; t += g) {
        const row = [];
        let p = null;
        for (let u = -R; u <= R; u += 0.5) {
          const x = w / 2 + u * c - t * s,
            y = h / 2 + u * s + t * c,
            i = (y | 0) * w + (x | 0),
            on = x >= 0 && y >= 0 && x < w && y < h && D[i] > v;
          if (on) {
            if (!p)
              p = [
                [x, y],
                [x, y],
              ];
            else p[1] = [x, y];
          } else if (p) {
            if (len(p) > 1.2) row.push(p);
            p = null;
          }
        }
        if (p && len(p) > 1.2) row.push(p);
        if (flip) {
          row.reverse();
          row.forEach((q) => q.reverse());
        }
        flip = !flip;
        out.push(...row);
      }
    }
    return out;
  }
  function waves(im, o, px) {
    const { w, h } = im,
      D = blur(dark(im, o.invert), w, h, 1),
      g = Math.max(1.5, (o.gap * 2.2) / px),
      out = [];
    let flip = false;
    for (let y = g / 2; y < h; y += g) {
      let p = [],
        f = 0,
        gapRun = 0;
      const row = [];
      for (let x = 0; x < w; x += 0.25) {
        const d = Math.max(0, D[(y | 0) * w + (x | 0)] - (0.5 - o.thr) * 0.3),
          a = Math.min(1, d * (0.6 + o.thr));
        if (a < 0.06) gapRun += 0.25;
        else gapRun = 0;
        f += ((0.25 * (0.5 + 2.6 * a)) / g) * 3.2;
        const q = [x, y + Math.sin(f) * a * g * 0.48];
        if (gapRun * px > 2.5) {
          if (p.length > 4) row.push(p);
          p = [];
        } else p.push(q);
      }
      if (p.length > 4) row.push(p);
      if (flip) {
        row.reverse();
        row.forEach((q) => q.reverse());
      }
      flip = !flip;
      out.push(...row);
    }
    return out;
  }
  function trace(im, o, px) {
    return o.mode === 'sketch' && im.e
      ? sketch(im, o, px)
      : o.mode === 'contours'
        ? contours(im, o)
        : o.mode === 'tone'
          ? tone(im, o, px)
          : o.mode === 'waves'
            ? waves(im, o, px)
            : centerline(im, o);
  }

  // ---------- stroke preparation ----------
  function clip(p, r) {
    const out = [];
    let cur = null,
      cut = false;
    const [X0, Y0, X1, Y1] = r;
    for (let i = 1; i < p.length; i++) {
      const [x1, y1] = p[i - 1],
        [x2, y2] = p[i],
        dx = x2 - x1,
        dy = y2 - y1;
      let a = 0,
        b = 1,
        ok = true;
      for (const [q, d] of [
        [x1 - X0, -dx],
        [X1 - x1, dx],
        [y1 - Y0, -dy],
        [Y1 - y1, dy],
      ]) {
        if (d === 0) {
          if (q < 0) ok = false;
        } else {
          const t = q / d;
          if (d < 0) {
            if (t > a) a = t;
          } else if (t < b) b = t;
        }
      }
      if (!ok || a > b) {
        cut = true;
        cur = null;
        continue;
      }
      const s = [x1 + a * dx, y1 + a * dy],
        e = [x1 + b * dx, y1 + b * dy];
      if (a > 0) {
        cur = null;
        cut = true;
      }
      if (!cur) {
        cur = [s];
        out.push(cur);
      }
      cur.push(e);
      if (b < 1) {
        cur = null;
        cut = true;
      }
    }
    return { out: out.filter((q) => len(q) > 0.02), cut };
  }
  // Joins strokes that touch. Where several meet, the straightest continuation wins
  function merge(ps, tol) {
    const G = new Map(),
      c = tol * 2,
      K = (q) => Math.round(q[0] / c) + ',' + Math.round(q[1] / c),
      used = new Uint8Array(ps.length),
      far = tol * 8;
    ps.forEach((p, i) => {
      for (const e of [0, 1]) {
        const k = K(p[e ? p.length - 1 : 0]);
        (G.get(k) || G.set(k, []).get(k)).push([i, e]);
      }
    });
    const lead = (p, e) => {
      const n = p.length,
        q = p[e ? n - 1 : 0];
      let i = 1,
        r = p[e ? n - 2 : 1];
      while (i < n - 1 && hyp(r[0] - q[0], r[1] - q[1]) < far) {
        i++;
        r = p[e ? n - 1 - i : i];
      }
      const L = hyp(q[0] - r[0], q[1] - r[1]) || 1;
      return [(q[0] - r[0]) / L, (q[1] - r[1]) / L];
    };
    const find = (t) => {
      const q = t[t.length - 1],
        x = Math.round(q[0] / c),
        y = Math.round(q[1] / c);
      let best = null,
        bs = -9,
        u = null;
      for (let a = -1; a < 2; a++)
        for (let b = -1; b < 2; b++)
          for (const [i, e] of G.get(x + a + ',' + (y + b)) || []) {
            if (used[i]) continue;
            const p = ps[i],
              r = p[e ? p.length - 1 : 0],
              d = hyp(r[0] - q[0], r[1] - q[1]);
            if (d > tol) continue;
            u ||= lead(t, 1);
            const v = lead(p, e),
              s = -(u[0] * v[0] + u[1] * v[1]) - (d / tol) * 0.2;
            if (s > bs) {
              bs = s;
              best = [i, e];
            }
          }
      return best;
    };
    const out = [];
    ps.forEach((p, i) => {
      if (used[i]) return;
      used[i] = 1;
      let q = p.slice();
      for (let side = 0; side < 2; side++) {
        let f;
        while ((f = find(q))) {
          used[f[0]] = 1;
          const n = ps[f[0]];
          const r = f[1] ? n.slice().reverse() : n;
          for (let j = 1; j < r.length; j++) q.push(r[j]);
        }
        q.reverse();
      }
      out.push(q);
    });
    return out;
  }
  function order(ps, from) {
    const n = ps.length;
    if (!n) return [];
    const b = bounds(ps),
      cell = Math.max(1, Math.sqrt(((b[2] - b[0] + 1) * (b[3] - b[1] + 1)) / n) * 1.5),
      G = new Map(),
      ck = (x, y) => Math.floor((x - b[0]) / cell) + ',' + Math.floor((y - b[1]) / cell),
      used = new Uint8Array(n);
    ps.forEach((p, i) => {
      for (const e of [0, 1]) {
        const q = p[e ? p.length - 1 : 0],
          k = ck(q[0], q[1]);
        (G.get(k) || G.set(k, []).get(k)).push([i, e]);
      }
    });
    const out = [],
      maxR = Math.ceil(Math.max(b[2] - b[0], b[3] - b[1]) / cell) + 2;
    let [x, y] = from || [b[0], b[3]];
    for (let k = 0; k < n; k++) {
      const cx = Math.floor((Math.min(b[2], Math.max(b[0], x)) - b[0]) / cell),
        cy = Math.floor((Math.min(b[3], Math.max(b[1], y)) - b[1]) / cell);
      let best = null,
        bd = 1e9;
      for (let r = 0; r <= maxR && (r - 1) * cell <= bd; r++)
        for (let i = -r; i <= r; i++)
          for (let j = -r; j <= r; j++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
            const L = G.get(cx + i + ',' + (cy + j));
            if (!L) continue;
            for (let m = L.length - 1; m >= 0; m--) {
              const [t, e] = L[m];
              if (used[t]) {
                L.splice(m, 1);
                continue;
              }
              const p = ps[t],
                q = p[e ? p.length - 1 : 0],
                d = hyp(q[0] - x, q[1] - y);
              if (d < bd) {
                bd = d;
                best = [t, e];
              }
            }
          }
      used[best[0]] = 1;
      let p = ps[best[0]];
      const z = p[p.length - 1];
      if (best[1]) p = p.slice().reverse();
      if (p.length > 3 && hyp(p[0][0] - z[0], p[0][1] - z[1]) < 0.01) {
        let m = 0,
          md = 1e9;
        p.forEach((q, i) => {
          const d = hyp(q[0] - x, q[1] - y);
          if (d < md) {
            md = d;
            m = i;
          }
        });
        if (m) p = p.slice(m, -1).concat(p.slice(0, m + 1));
      }
      out.push(p);
      [x, y] = p[p.length - 1];
    }
    return out;
  }

  // ---------- machine ----------
  // Limits of the nozzle, in bed millimetres (printable area of the CC2)
  const LIM = { x0: 1, x1: 255, y0: 1, y1: 255, zmin: 3, zmax: 200 };
  const axis = (d) => 44.64 + (d / 2) * Math.SQRT2; // pen axis in front of the nozzle, from the V of the holder
  const reach = (c) => LIM.y1 - axis(c.d) - c.oy; // furthest point of the bed the pen can touch
  // sheet: {w,h,x,y,m}; (x,y) is its front left corner on the bed
  const toBed = (s, c, q) => [s.x + q[0] + c.ox, s.y + s.h - q[1] + axis(c.d) + c.oy];
  function area(s, c) {
    const top = Math.max(s.m, s.y + s.h - reach(c));
    return [
      Math.max(s.m, LIM.x0 - s.x - c.ox),
      top,
      Math.min(s.w - s.m, LIM.x1 - s.x - c.ox),
      Math.min(s.h - s.m, s.y + s.h + axis(c.d) + c.oy - LIM.y0),
    ];
  }

  // Time with trapezoidal speeds and corner limits, like the firmware planner
  function duration(ps, c) {
    const A = c.acc,
      scv = 9,
      jd = (scv * scv * (Math.SQRT2 - 1)) / A,
      leg = (d, v, a) => (d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a));
    let t = 0,
      x = null,
      y = null;
    const lift = 2 * leg(c.lift, 20, 1200);
    for (const p of ps) {
      if (x !== null) t += leg(hyp(p[0][0] - x, p[0][1] - y), c.vt, A);
      t += lift;
      const n = p.length - 1,
        L = [],
        V = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) L.push(hyp(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1e-6);
      for (let i = 1; i < n; i++) {
        const cos =
            -((p[i][0] - p[i - 1][0]) * (p[i + 1][0] - p[i][0]) + (p[i][1] - p[i - 1][1]) * (p[i + 1][1] - p[i][1])) /
            (L[i - 1] * L[i]),
          s = Math.sqrt(Math.max(0, 0.5 * (1 - Math.max(-0.999999, Math.min(0.999999, cos)))));
        let v2 = c.vd * c.vd;
        if (s < 0.999999)
          v2 = Math.min(
            v2,
            ((jd * s) / (1 - s)) * A,
            (0.5 * Math.min(L[i - 1], L[i]) * A * s) / Math.sqrt(Math.max(1e-9, 0.5 * (1 + cos))),
          );
        V[i] = Math.sqrt(v2);
      }
      for (let i = 1; i <= n; i++) V[i] = Math.min(V[i], Math.sqrt(V[i - 1] ** 2 + 2 * A * L[i - 1]));
      for (let i = n - 1; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * A * L[i]));
      for (let i = 0; i < n; i++) {
        const a = V[i],
          b = V[i + 1],
          m = Math.min(c.vd, Math.sqrt((a * a + b * b) / 2 + A * L[i])),
          da = (m * m - a * a) / 2 / A,
          db = (m * m - b * b) / 2 / A;
        t += (m - a) / A + (m - b) / A + Math.max(0, L[i] - da - db) / m;
      }
      [x, y] = p[n];
    }
    return t;
  }
  // Clip, join, simplify and order the strokes of one pen
  function plan(polys, s, c) {
    const r = area(s, c);
    let cut = 0,
      all = [];
    if (r[2] <= r[0] || r[3] <= r[1]) return { strokes: [], cut: polys.length };
    for (const p of polys) {
      const q = clip(p, r);
      if (q.cut) cut++;
      all.push(...q.out);
    }
    all = merge(all, 0.12).map((p) => simplify(p, 0.025));
    return { strokes: order(all), cut };
  }

  const f3 = (v) => {
    const s = v.toFixed(3);
    return +s === 0 ? '0' : String(+s);
  };
  const hms = (t) => {
    t = Math.max(1, Math.round(t));
    const h = (t / 3600) | 0,
      m = ((t % 3600) / 60) | 0,
      s = t % 60;
    return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + s + 's';
  };
  function wrap(title, body, o = {}) {
    const L = [
      '; HEADER_BLOCK_START',
      '; ' + title,
      '; Centaurink, pen plotter for the Elegoo Centauri Carbon 2',
      '; total layer number: 1',
      '; estimated printing time (normal mode) = ' + hms(o.time || 20),
      '; HEADER_BLOCK_END',
      '',
    ];
    if (o.thumb) {
      L.push('; THUMBNAIL_BLOCK_START', '', ';', '; thumbnail begin 144x144 ' + o.thumb.length);
      for (let i = 0; i < o.thumb.length; i += 78) L.push('; ' + o.thumb.slice(i, i + 78));
      L.push('; thumbnail end', '; THUMBNAIL_BLOCK_END', '');
    }
    return L.concat('; EXECUTABLE_BLOCK_START', body, '; EXECUTABLE_BLOCK_END', '').join('\n');
  }
  function safe(c) {
    return [
      'G90',
      'M220 S100',
      'M104 S0 ; nozzle stays cold',
      'M140 S0 ; bed stays cold',
      'M106 S0',
      'M204 S' + Math.round(c.acc),
    ];
  }
  const go = (b, v) => `G1 X${f3(b[0])} Y${f3(b[1])} F${Math.round(v * 60)}`;
  // Height for the moves outside the drawing: never below the pen lift
  const high = (c) => `G1 Z${f3(Math.max(20, c.z + c.lift))} F1200`;
  const G = {
    prepare: () => [
      'G90',
      'M140 S0',
      'G28 ; homing, the firmware heats the nozzle to 140',
      'M104 S0',
      'G1 Y245 F3000 ; leave the waste bin',
      'G1 Z120 F1200 ; lower the bed',
      'M204 S2000',
      'G1 X128 Y100 F9000 ; bring the head within reach',
      'M106 S255 ; cool the nozzle',
      'M109 S50 ; wait until it is close to 50 C',
      'M104 S0',
      'M106 S0',
      'M400',
    ],
    dry: (s, c) => {
      const k = [
        [0, s.h],
        [0, 0],
        [s.w, 0],
        [s.w, s.h],
        [0, s.h],
      ].map((q) => lim(toBed(s, c, q)));
      return [
        ...safe(c),
        'G1 Z60 F1200',
        ...k.map((q) => go(q, 80)),
        'G1 Z120 F1200 ; room to fit the paper and the holder',
        'G1 X128 Y100 F4800',
        'M400',
      ];
    },
    height: (s, c) => [
      ...safe(c),
      'G1 Z60 F1200',
      go(lim(toBed(s, c, spot(s))), 80),
      'G1 Z20 F1200',
      `G1 Z${f3(c.z + 2)} F300 ; slide the pen down to the paper, then tighten the screw`,
      'M400',
    ],
    frame: (s, c, b) => [
      ...safe(c),
      high(c),
      go(toBed(s, c, [b[0], b[3]]), 80),
      `G1 Z${f3(c.z + c.lift)} F1200`,
      ...[
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
      ].map((q) => go(toBed(s, c, q), 40)),
      'M400',
      'G4 P1500',
      high(c),
      'M400',
    ],
    draw: (s, c, ps) => {
      const up = `G1 Z${f3(c.z + c.lift)} F1200`,
        dn = `G1 Z${f3(c.z)} F1200`,
        L = [...safe(c), high(c), go(toBed(s, c, ps[0][0]), c.vt), up];
      ps.forEach((p, i) => {
        if (i) L.push(go(toBed(s, c, p[0]), c.vt));
        L.push(dn);
        for (let j = 1; j < p.length; j++) {
          const q = toBed(s, c, p[j]);
          L.push(j === 1 ? go(q, c.vd) : `G1 X${f3(q[0])} Y${f3(q[1])}`);
        }
        L.push(up);
      });
      L.push('G1 Z60 F1200 ; done, lower the bed', 'G1 X128 Y245 F9000', 'M400');
      return L;
    },
  };
  const lim = (b) => [Math.min(LIM.x1, Math.max(LIM.x0, b[0])), Math.min(LIM.y1, Math.max(LIM.y0, b[1]))];
  const spot = (s) => [Math.min(10, s.w / 2), s.h - Math.min(10, s.h / 2)]; // where the pen height is set: 10 mm from the front left corner
  // Read a finished file back and refuse anything unexpected
  function verify(t, prep) {
    const ok = /^(G1|G90|G4|M400|M204|M220|M104|M140|M106)$/;
    let z = null,
      n = 0;
    for (const raw of t.split('\n')) {
      const l = raw.split(';')[0].trim();
      if (!l) continue;
      n++;
      const w = l.split(/\s+/);
      if (!ok.test(w[0]) && !(prep && /^(G28|M109)$/.test(w[0]))) throw Error('unexpected command: ' + l);
      const v = {};
      for (const a of w.slice(1)) {
        v[a[0]] = +a.slice(1);
        if (!isFinite(v[a[0]])) throw Error('unreadable value: ' + l);
      }
      if ('E' in v) throw Error('unexpected extrusion: ' + l);
      if ((w[0] === 'M104' || w[0] === 'M140') && v.S !== 0) throw Error('unexpected heating: ' + l);
      if (w[0] === 'M109' && v.S > 50) throw Error('unexpected heating: ' + l);
      if (w[0] === 'G1') {
        if ('X' in v && (v.X < 0 || v.X > 256)) throw Error('X out of range: ' + l);
        if ('Y' in v && (v.Y < 0 || v.Y > 256)) throw Error('Y out of range: ' + l);
        if ('Z' in v) {
          if (v.Z < LIM.zmin || v.Z > LIM.zmax) throw Error('Z out of range: ' + l);
          z = v.Z;
        } else if (z === null && !prep) throw Error('move before the height is set: ' + l);
      }
    }
    return n;
  }

  // ---------- zip, stored without compression ----------
  const CRC = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function zip(files, when = new Date()) {
    const e = new TextEncoder(),
      parts = [],
      cd = [];
    let off = 0;
    const dt = ((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)) >>> 0,
      dd = (((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) >>> 0;
    for (const [name, txt] of files) {
      const n = e.encode(name),
        b = e.encode(txt);
      let c = 0xffffffff;
      for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
      c = (c ^ 0xffffffff) >>> 0;
      const h = (sig, extra) => {
        const v = new DataView(new ArrayBuffer(extra ? 46 : 30));
        let o = 0;
        const w2 = (x) => {
            v.setUint16(o, x, true);
            o += 2;
          },
          w4 = (x) => {
            v.setUint32(o, x, true);
            o += 4;
          };
        w4(sig);
        if (extra) w2(20);
        w2(20);
        w2(0x800);
        w2(0);
        w2(dt);
        w2(dd);
        w4(c);
        w4(b.length);
        w4(b.length);
        w2(n.length);
        w2(0);
        if (extra) {
          w2(0);
          w2(0);
          w2(0);
          w4(0);
          w4(off);
        }
        return new Uint8Array(v.buffer);
      };
      parts.push(h(0x04034b50), n, b);
      cd.push(h(0x02014b50, 1), n);
      off += 30 + n.length + b.length;
    }
    const size = cd.reduce((a, x) => a + x.length, 0),
      v = new DataView(new ArrayBuffer(22));
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, off, true);
    const all = [...parts, ...cd, new Uint8Array(v.buffer)],
      out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
    let o = 0;
    for (const x of all) {
      out.set(x, o);
      o += x.length;
    }
    return out;
  }

  root.Core = {
    flatten,
    matrix,
    mul,
    len,
    bounds,
    simplify,
    smooth,
    union,
    inset,
    hatch,
    text,
    shape,
    SHAPES,
    unitShape,
    letters,
    sketch,
    trace,
    isPoly,
    plan,
    area,
    axis,
    reach,
    toBed,
    duration,
    hms,
    wrap,
    G,
    spot,
    verify,
    zip,
    LIM,
  };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
