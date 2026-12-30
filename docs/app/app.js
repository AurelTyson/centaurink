// Interface of the Centauri Carbon 2 pen plotter. Geometry and G-code live in core.js.
{
  const C = Core,
    { loc, locn } = I18N, // interface texts, written in English and translated by ../i18n.js
    $ = (id) => document.getElementById(id),
    esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
  const num2 = (n, d = 1) =>
      (+n)
        .toFixed(d)
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '')
        .replace('.', I18N.comma),
    uid = () => Math.random().toString(36).slice(2, 9),
    clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const INK = [
    ['#10142b', loc('Black')],
    ['#2340d6', loc('Blue')],
    ['#d3222a', loc('Red')],
    ['#11803f', loc('Green')],
  ];
  const FMT = {
    A5: ['A5', 210, 148],
    A6: ['A6', 148, 105],
    P15: ['Photo 10 × 15', 150, 100],
    SQ: [loc('Square 20 cm'), 200, 200],
    DL: [loc('DL envelope'), 220, 110],
    C6: [loc('C6 envelope'), 162, 114],
    BR: [loc('Index card'), 125, 75],
    X: [loc('Other'), 0, 0],
  };
  const KEY = 'cc2-plotter-1';
  // The default pen lift went from 4 to 15 mm. Sheets saved before that follow, unless their lift was changed by hand
  const REV = 2,
    upgrade = (pen, rev) => (rev >= REV || pen.lift !== 4 ? pen : { ...pen, lift: 15 });
  const sample = () => ({
    name: loc('happy holidays'),
    sheet: { f: 'A5', land: true, w: 210, h: 148, x: 23, y: 28, m: 5 },
    pen: { d: 9, tip: 0.5, z: 5, lift: 15, vd: 50, vt: 150, acc: 1500, ox: 0, oy: 0 },
    objs: [
      {
        id: 't',
        type: 'text',
        x: 105,
        y: 78,
        rot: 0,
        pen: 1,
        text: loc('Happy\nHolidays'),
        font: 'gf:Great Vibes',
        size: 26,
        align: 'center',
        line: 0.9,
        track: 0,
        mode: 'center',
        gap: 0.6,
        angle: 45,
      },
      {
        id: 'a',
        type: 'shape',
        x: 32,
        y: 33,
        rot: 0,
        pen: 1,
        kind: 'flake',
        w: 36,
        h: 41,
        mode: 'line',
        gap: 0.8,
        angle: 45,
      },
      {
        id: 'b',
        type: 'shape',
        x: 178,
        y: 112,
        rot: 12,
        pen: 1,
        kind: 'flake',
        w: 29,
        h: 33,
        mode: 'line',
        gap: 0.8,
        angle: 45,
      },
      {
        id: 'c',
        type: 'shape',
        x: 180,
        y: 30,
        rot: 24,
        pen: 1,
        kind: 'flake',
        w: 17,
        h: 19.5,
        mode: 'line',
        gap: 0.8,
        angle: 45,
      },
    ],
  });

  // Hands a file over to the visitor
  function download(filename, data) {
    const a = document.createElement('a'),
      url = URL.createObjectURL(data);
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e4);
  }
  let S = sample(),
    A = {},
    sel = null,
    mode = 'sel',
    hist = [],
    fut = [],
    fonts = {},
    index = [],
    P = null,
    sim = 1,
    playing = false,
    noteT = 0,
    booted = false;
  let warned = false; // the message on screen describes the current drawing
  const note = (t, ms = 5000) => {
    warned = false;
    $('note').innerHTML = t ? '<span>' + esc(t) + '</span>' : '';
    clearTimeout(noteT);
    if (t && ms) noteT = setTimeout(() => ($('note').textContent = ''), ms);
  };
  const warn = (t) => {
    note(t, 0);
    warned = true;
  };
  const mins = (t) =>
    t < 90
      ? Math.max(1, Math.round(t)) + ' s'
      : t < 3570
        ? Math.round(t / 60) + ' min'
        : Math.floor((t + 30) / 3600) + ' h ' + String(Math.floor(((t + 30) % 3600) / 60)).padStart(2, '0');
  const cur = () => S.objs.find((o) => o.id === sel);

  // ---------- state, history, storage ----------
  let shot = '';
  const save = () => {
    const used = new Set(S.objs.flatMap((o) => [o.asset, o.font]));
    for (const h of [...hist, ...fut]) for (const k in A) if (h.includes('"' + k + '"')) used.add(k);
    for (const k in A) if (!used.has(k) && A[k].t !== 'font') delete A[k];
    try {
      localStorage.setItem(KEY, JSON.stringify({ rev: REV, S, A }));
    } catch (e) {}
  };
  let comT = 0;
  const commit = (now) => {
    clearTimeout(comT);
    const f = () => {
      const j = JSON.stringify(S);
      if (j === shot) return;
      hist.push(shot);
      if (hist.length > 80) hist.shift();
      fut = [];
      shot = j;
      save();
      btns();
    };
    now ? f() : (comT = setTimeout(f, 450));
  };
  const jump = (from, to) => {
    commit(true);
    if (!from.length) return;
    to.push(shot);
    shot = from.pop();
    S = JSON.parse(shot);
    if (!cur()) sel = null;
    save();
    ui();
    change();
  };
  const btns = () => {
    $('undo').disabled = !hist.length;
    $('redo').disabled = !fut.length;
  };

  // ---------- fonts ----------
  const pend = {};
  function font(id) {
    if (fonts[id]) return fonts[id];
    if (A[id]) return (fonts[id] = A[id].font);
    if (!pend[id])
      pend[id] = fetch('fonts/' + id.replace(/[^\w-]/g, '') + '.json')
        .then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        })
        .then((f) => {
          fonts[id] = f;
          change();
          if (cur()?.font === id && !$('props').contains(document.activeElement)) props();
        })
        .catch(() => {
          delete pend[id];
          note(loc('This font could not be loaded.'));
        });
    return null;
  }
  const script = (src) =>
    new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = no;
      document.head.append(s);
    });
  async function importFont(file) {
    try {
      if (!window.opentype) await script('https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.min.js');
      const f = opentype.parse(await file.arrayBuffer()),
        k = 1000 / f.unitsPerEm,
        g = {},
        kern = {},
        r = (v) => Math.round(v * k);
      const all =
        Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') +
        'àâäáãåæçéèêëíìîïñóòôöõøœúùûüýÿßÀÂÄÁÃÅÆÇÉÈÊËÍÌÎÏÑÓÒÔÖÕØŒÚÙÛÜÝ«»“”‘’…–—·•°€';
      for (const c of all) {
        const G = f.charToGlyph(c);
        if (!G || !G.index) continue;
        g[c] = [
          r(G.advanceWidth),
          G.path.commands
            .map((q) =>
              q.type === 'Z'
                ? 'Z'
                : q.type +
                  (q.type === 'C'
                    ? [q.x1, q.y1, q.x2, q.y2, q.x, q.y]
                    : q.type === 'Q'
                      ? [q.x1, q.y1, q.x, q.y]
                      : [q.x, q.y]
                  )
                    .map(r)
                    .join(' '),
            )
            .join(''),
        ];
      }
      const L = [...'AFLPTVWYavwyort.,'].filter((c) => g[c]);
      for (const a of L)
        for (const b of L) {
          const v = r(f.getKerningValue(f.charToGlyph(a), f.charToGlyph(b)));
          if (v) kern[a + b] = v;
        }
      const cap = g.H ? r(f.charToGlyph('H').getBoundingBox().y2) : 700,
        id = 'u' + uid(),
        name = file.name.replace(/\.\w+$/, '').slice(0, 40);
      A[id] = {
        t: 'font',
        font: { id, name, cat: 'Imported', kind: 'outline', upm: 1000, cap: cap || 700, glyphs: g, kern },
      };
      const o = cur();
      if (o?.type === 'text') {
        o.font = id;
        commit(true);
        ui();
        change();
      }
      note(loc('Font added:') + ' ' + name);
    } catch (e) {
      note(loc('This font could not be read. Try a .ttf or .otf file.'));
    }
  }

  // Fonts of the computer and of Google Fonts: the browser writes the text, core.js traces it
  // Each entry: name, or name:weight. Best rendering by default: * centre line, # filled with hatching, else outline
  const SYS = {
    Handwritten:
      'Snell Roundhand*|Zapfino*|Bradley Hand*|SignPainter|Savoye LET*|Apple Chancery*|Brush Script MT|Noteworthy*|Marker Felt|Chalkboard SE*|Chalkboard*|Chalkduster|Comic Sans MS|Segoe Script*|Ink Free*',
    Decorative:
      'Papyrus|Herculanum|Luminari|Trattatello|Party LET|Phosphate|Rosewood Std|Academy Engraved LET|Copperplate|Jazz LET|Synchro LET|Blackmoor LET|Bordeaux Roman Bold LET|Stencil|Harrington|Curlz MT|Algerian|Impact|Arial Black|Arial Rounded MT Bold|Krungthep|Silom',
    Serif:
      'American Typewriter|Rockwell|Superclarendon|Didot|Bodoni 72|Bodoni 72 Smallcaps|Baskerville|Big Caslon|Cochin|Hoefler Text|Georgia|Palatino|Times New Roman|Iowan Old Style|Charter|Athelas|Marion|PT Serif',
    'Sans serif':
      'Futura:500|Avenir Next|Avenir Next Condensed|Avenir|Gill Sans|Optima|Skia|Helvetica Neue|Helvetica|Arial|Seravek|Trebuchet MS|Verdana|Tahoma|DIN Alternate:700|DIN Condensed:700|PT Sans|Kefa|Segoe UI|Calibri',
    Monospaced: 'Menlo|Monaco|Courier New*|Andale Mono|PT Mono|Consolas',
  };
  const GOO = {
    Calligraphy:
      'Allura*|Alex Brush*|Great Vibes*|Sacramento*|Parisienne*|Pinyon Script*|Tangerine:700*|Italianno*|Petit Formal Script*|Rouge Script*|Arizonia*|Imperial Script*|Luxurious Script*|Corinthia*|Ephesis*|Carattere*|Style Script*|Birthstone*|WindSong*|Euphoria Script*|Mea Culpa*|Send Flowers*|Love Light*|Ballet*|Qwigley*|Ruthie*|Mr De Haviland*|Herr Von Muellerhoff*|Monsieur La Doulaise*|Mrs Saint Delafield*',
    Handwriting:
      'Caveat*|Dancing Script*|Homemade Apple*|La Belle Aurore*|Marck Script*|Bad Script*|Kristi*|Reenie Beanie*|Shadows Into Light*|Nothing You Could Do*|Cedarville Cursive*|Dawning of a New Day*|Zeyada*|Waiting for the Sunrise*|Meow Script*|Oooh Baby*|Patrick Hand*|Handlee*|Architects Daughter*|Covered By Your Grace*|Gloria Hallelujah*|Indie Flower*|Rock Salt*',
    'School cursive': 'Playwrite FR Trad*|Playwrite FR Moderne*|Playwrite BE VLG*',
    'Brush script':
      'Lobster#|Pacifico#|Kaushan Script#|Satisfy#|Yellowtail#|Cookie#|Courgette#|Niconne#|Norican#|Playball#|Grand Hotel#|Leckerli One#|Oleo Script#|Damion#|Engagement#',
    'Card titles':
      'Amatic SC*|Playfair Display|Cormorant Garamond:500|Cinzel Decorative|Poiret One*|Josefin Sans*|Quicksand*|Abril Fatface#|Limelight#',
    'Holidays and children':
      'Mountains of Christmas|Emilys Candy|Henny Penny|Kranky|Fredoka:600#|Baloo 2:700#|Chewy#|Bubblegum Sans#|Cherry Bomb One#|Bangers#|Londrina Outline',
  };
  const parse = (t) =>
    Object.fromEntries(
      Object.entries(t).map(([c, l]) => [
        c,
        l.split('|').map((x) => {
          const [, n, w, s] = x.match(/^([^:*#]+)(?::(\d+))?([*#])?$/);
          return { n, w: +w || 400, m: s === '*' ? 'center' : s === '#' ? 'both' : 'line' };
        }),
      ]),
    );
  const LIB = { sys: parse(SYS), gf: parse(GOO) },
    isTraced = (id) => /^(sys|gf):/.test(id),
    cleanName = (n) =>
      n
        .replace(/["'\\;{}<>&]/g, '')
        .trim()
        .slice(0, 60);
  const fam = (id) => {
    const i = id.indexOf(':'),
      src = id.slice(0, i),
      n = cleanName(id.slice(i + 1));
    return {
      src,
      w: 400,
      m: 'line',
      ...Object.values(LIB[src])
        .flat()
        .find((f) => f.n === n),
      n,
    };
  };
  const mc = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const installed = (n) =>
    ['monospace', 'serif'].some((b) => {
      const t = 'mmwwlli&@Rg0qJ';
      mc.font = '72px ' + b;
      const w = mc.measureText(t).width;
      mc.font = `72px "${n}",${b}`;
      return Math.abs(mc.measureText(t).width - w) > 0.01;
    });
  let sysOk = null;
  const system = () =>
    (sysOk ??= Object.fromEntries(
      Object.entries(LIB.sys)
        .map(([c, l]) => [c, l.filter((f) => installed(f.n))])
        .filter((e) => e[1].length),
    ));
  const gurl = (fs) =>
    'https://fonts.googleapis.com/css2?' +
    fs
      .map((f) => 'family=' + encodeURIComponent(f.n).replace(/%20/g, '+') + (f.w !== 400 ? ':wght@' + f.w : ''))
      .join('&') +
    '&display=swap';
  const sheetLink = (href, ok, no) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.onload = ok;
    l.onerror = no;
    document.head.append(l);
  };
  const web = {},
    seen = {},
    back = {}; // web font name -> state; categories already previewed
  function webReady(f, css, text) {
    const k = f.n + (f.b ? '+' : '');
    if (!web[k]) {
      web[k] = 'wait';
      sheetLink(
        gurl([f]),
        () => {
          web[k] = 'css';
          change();
        },
        () => {
          web[k] = 'none';
          if (!f.b)
            for (const o of S.objs)
              if (o.font === 'gf:' + f.n) [o.font, o.mode] = back[o.font] || ['gf:Sacramento', 'center'];
          commit(true);
          ui();
          change();
          note(loc('Google Fonts has no font called “{0}”, or it could not be loaded.', f.n), 8000);
        },
      );
    }
    if (web[k] === 'none') return true;
    if (web[k] !== 'css') return false;
    const t = css + [...new Set(text)].sort().join('');
    if (web[t] === 1) return true;
    if (!web[t]) {
      web[t] = 'wait';
      document.fonts.load(css, text || 'A').then(
        () => {
          web[t] = 1;
          change();
        },
        () => {
          delete web[t];
        },
      );
    }
    return false;
  }
  const traced = new Map();
  function traceText(o) {
    const f = fam(o.font),
      mid = o.mode === 'center',
      key = JSON.stringify([o.font, o.text, o.align, o.line, o.track, !!o.bold, !!o.ital, mid]);
    if (traced.has(key)) return traced.get(key);
    const css = (px) => `${o.ital ? 'italic ' : ''}${o.bold ? 700 : f.w} ${px}px "${f.n}", sans-serif`;
    if (f.src === 'gf' && !webReady(f, css(40), o.text)) return null;
    mc.font = css(200);
    const up = mc.measureText('H').actualBoundingBoxAscent / 200 || 0.7,
      rows = String(o.text).split('\n');
    let cap = mid ? 150 : 230,
      W,
      H,
      x0,
      y0,
      L;
    for (let go = 0; go < 4; go++) {
      mc.font = css(cap / up);
      const tr = (o.track || 0) * cap,
        m = (t) => mc.measureText(t);
      L = rows.map((t) => {
        const cs = [...t],
          q = tr ? cs.map((c, i) => [c, m(cs.slice(0, i).join('')).width + i * tr]) : [[t, 0]];
        let a = 0,
          b = 0,
          u = 0,
          d = 0;
        for (const [c, x] of q) {
          const z = m(c);
          a = Math.min(a, x - z.actualBoundingBoxLeft);
          b = Math.max(b, x + z.actualBoundingBoxRight);
          u = Math.max(u, z.actualBoundingBoxAscent);
          d = Math.max(d, z.actualBoundingBoxDescent);
        }
        return { q, w: m(t).width + tr * Math.max(0, cs.length - 1), a, b, u, d };
      });
      const wide = Math.max(...L.map((l) => l.w), 1),
        lh = (cap / 0.7) * (o.line || 1.2),
        s = o.align === 'left' ? 0 : o.align === 'right' ? 1 : 0.5;
      L.forEach((l, i) => {
        l.x = (wide - l.w) * s;
        l.y = i * lh;
      });
      x0 = Math.min(...L.map((l) => l.x + l.a)) - 5;
      y0 = Math.min(...L.map((l) => l.y - l.u)) - 5;
      W = Math.ceil(Math.max(...L.map((l) => l.x + l.b)) - x0 + 5);
      H = Math.ceil(Math.max(...L.map((l) => l.y + l.d)) - y0 + 5);
      const over = Math.max(Math.sqrt((W * H) / (mid ? 3e6 : 6e6)), W / 9000, H / 9000);
      if (over <= 1.001) break;
      cap /= over * 1.02;
    }
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.font = css(cap / up);
    for (const l of L) for (const [t, dx] of l.q) x.fillText(t, l.x + dx - x0, l.y - y0);
    const d = x.getImageData(0, 0, W, H).data,
      a = new Uint8Array(W * H);
    for (let i = 0; i < a.length; i++) a[i] = d[4 * i + 3];
    const r = { ps: C.letters({ w: W, h: H, a }, mid, cap * 0.03), cap };
    traced.set(key, r);
    if (traced.size > 40) traced.delete(traced.keys().next().value);
    return r;
  }

  // ---------- SVG and image import ----------
  function readSvg(txt) {
    const doc = new DOMParser().parseFromString(txt, 'image/svg+xml'),
      rootEl = doc.documentElement;
    if (rootEl.localName !== 'svg') throw Error();
    const css = {};
    for (const st of doc.getElementsByTagName('style'))
      for (const [, s, b] of st.textContent.matchAll(/([^{}]+)\{([^}]*)\}/g))
        for (const c of s.split(','))
          if (/^\s*\.[\w-]+\s*$/.test(c)) css[c.trim().slice(1)] = (css[c.trim().slice(1)] || '') + ';' + b;
    const vb = (rootEl.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number),
      dim = Math.max(vb[2] || parseFloat(rootEl.getAttribute('width')) || 300, vb[3] || 0),
      items = [];
    let texts = 0,
      count = 0;
    const prop = (e, n) => {
      const s =
          (e.getAttribute('class') || '')
            .split(/\s+/)
            .map((c) => css[c] || '')
            .join(';') +
          ';' +
          (e.getAttribute('style') || ''),
        m = [...s.matchAll(new RegExp('(?:^|;)\\s*' + n + '\\s*:\\s*([^;!]+)', 'g'))].pop();
      return (m ? m[1] : e.getAttribute(n) || '').trim();
    };
    const n = (e, a, d = 0) => {
      const v = parseFloat(e.getAttribute(a));
      return isFinite(v) ? v : d;
    };
    const walk = (e, m, fill, stroke, depth) => {
      if (depth > 40 || ++count > 60000) return;
      const t = e.localName;
      if (
        /^(defs|clipPath|mask|symbol|marker|pattern|style|script|title|desc|metadata|linearGradient|radialGradient|filter|foreignObject)$/.test(
          t,
        ) &&
        depth
      )
        return;
      if (prop(e, 'display') === 'none' || prop(e, 'visibility') === 'hidden') return;
      m = C.mul(m, C.matrix(e.getAttribute('transform')));
      fill = prop(e, 'fill') || fill;
      stroke = prop(e, 'stroke') || stroke;
      let d = '';
      if (t === 'path') d = e.getAttribute('d') || '';
      else if (t === 'rect') {
        const x = n(e, 'x'),
          y = n(e, 'y'),
          w = n(e, 'width'),
          h = n(e, 'height');
        let rx = n(e, 'rx', n(e, 'ry')),
          ry = n(e, 'ry', rx);
        rx = Math.min(rx, w / 2);
        ry = Math.min(ry, h / 2);
        if (w && h)
          d = rx
            ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
            : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      } else if (t === 'circle' || t === 'ellipse') {
        const x = n(e, 'cx'),
          y = n(e, 'cy'),
          a = n(e, t === 'circle' ? 'r' : 'rx'),
          b = t === 'circle' ? a : n(e, 'ry');
        if (a && b) d = `M${x - a} ${y}A${a} ${b} 0 0 1 ${x + a} ${y}A${a} ${b} 0 0 1 ${x - a} ${y}Z`;
      } else if (t === 'line') d = `M${n(e, 'x1')} ${n(e, 'y1')}L${n(e, 'x2')} ${n(e, 'y2')}`;
      else if (t === 'polyline' || t === 'polygon') {
        const v = (e.getAttribute('points') || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
        if (v.length > 3) d = 'M' + v.slice(0, v.length & ~1).join(' ') + (t === 'polygon' ? 'Z' : '');
      } else if (t === 'text') {
        texts++;
        return;
      } else if (t === 'use') {
        const r = e.getAttribute('href') || e.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '',
          q = r[0] === '#' && doc.getElementById(r.slice(1));
        if (q) {
          const mm = C.mul(m, [1, 0, 0, 1, n(e, 'x'), n(e, 'y')]);
          if (q.localName === 'symbol') for (const c of q.children) walk(c, mm, fill, stroke, depth + 1);
          else walk(q, mm, fill, stroke, depth + 1);
        }
        return;
      }
      if (d) {
        const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1,
          f = fill !== 'none' && fill !== 'transparent';
        let subs = [];
        try {
          subs = C.flatten(d, dim / 3000 / k);
        } catch (x) {}
        const ps = subs.map((s) => ({
          c: s.c || f,
          p: s.p.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]),
        }));
        if (ps.length) items.push({ f, e: prop(e, 'fill-rule') === 'evenodd', s: ps });
      } else for (const c of e.children) walk(c, m, fill, stroke, depth + 1);
    };
    walk(rootEl, [1, 0, 0, 1, 0, 0], 'black', 'none', 0);
    const b = C.bounds(items.flatMap((i) => i.s.map((s) => s.p)));
    if (!b) throw Error('vide');
    const w = b[2] - b[0] || 1,
      h = b[3] - b[1] || 1,
      q = 200 / Math.max(w, h),
      r = (v) => Math.round(v * 100) / 100;
    for (const i of items) for (const s of i.s) s.p = s.p.map((p) => [r((p[0] - b[0]) * q), r((p[1] - b[1]) * q)]);
    return { t: 'svg', w: r(w * q), h: r(h * q), items, texts, filled: items.some((i) => i.f) };
  }
  const place = (r) => {
    const m = S.sheet.m * 2 + 12,
      a = C.area(S.sheet, S.pen),
      W = Math.min(S.sheet.w - m, a[2] - a[0]),
      H = Math.min(S.sheet.h - m, a[3] - a[1]),
      w = Math.min(W, H / r) * 0.85;
    return {
      x: S.sheet.w / 2,
      y: (a[1] + a[3]) / 2,
      w: +w.toFixed(1),
      h: +(w * r).toFixed(1),
      rot: 0,
      pen: cur()?.pen ?? 1,
    };
  };
  const addObj = (o) => {
    tab = null;
    query = '';
    S.objs.push((o = { id: uid(), ...o }));
    sel = o.id;
    commit(true);
    ui();
    change();
    return o;
  };
  async function openFile(f) {
    if (!f) return;
    if (/\.(ttf|otf|woff)$/i.test(f.name)) return importFont(f);
    if (/\.json$/i.test(f.name)) return openWork(f);
    if (/\.svg$/i.test(f.name) || f.type === 'image/svg+xml') {
      try {
        const a = readSvg(await f.text()),
          id = 'v' + uid();
        A[id] = a;
        addObj({
          type: 'svg',
          asset: id,
          name: f.name.replace(/\.svg$/i, ''),
          ...place(a.h / a.w),
          mode: 'line',
          gap: 0.8,
          angle: 45,
        });
        note(
          a.texts
            ? loc('The texts in this SVG are skipped: convert them to paths before you import it.')
            : loc('SVG added.'),
        );
      } catch (e) {
        note(loc('This SVG holds no readable path.'));
      }
      return;
    }
    try {
      const url = URL.createObjectURL(f),
        im = await new Promise((ok, no) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = no;
          i.src = url;
        }),
        k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)),
        c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(im.naturalWidth * k));
      c.height = Math.max(2, Math.round(im.naturalHeight * k));
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const id = 'i' + uid();
      A[id] = { t: 'image', src: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
      const photo = isPhoto(x),
        oid = uid();
      if (photo) fresh.add(oid);
      addObj({
        id: oid,
        type: 'image',
        asset: id,
        name: f.name.replace(/\.\w+$/, ''),
        ...place(c.height / c.width),
        ...IMG,
        mode: photo ? 'sketch' : 'centerline',
        cut: photo,
      });
      note(
        photo
          ? loc('Photo added: its subject is cut out, then redrawn in lines. The first time, 5 MB have to load.')
          : loc('Drawing added.'),
        8000,
      );
    } catch (e) {
      note(loc('This picture could not be read. Try a JPEG or a PNG.'));
    }
  }
  // ---------- photos: subject, crop, line map ----------
  const IMG = {
      thr: 0.25,
      res: 420,
      levels: 3,
      gap: 1.2,
      min: 6,
      invert: false,
      detail: 0.5,
      fine: 720,
      short: 2,
      shade: 0,
    },
    FULL = [0, 0, 1, 1],
    fresh = new Set();
  // A drawing on paper is evenly light and nearly grey once blurred, even under uneven lighting; a photo is not
  function isPhoto(x) {
    const c = document.createElement('canvas'),
      n = 48;
    c.width = c.height = n;
    const y = c.getContext('2d', { willReadFrequently: true });
    y.imageSmoothingQuality = 'high';
    y.drawImage(x.canvas, 0, 0, n, n);
    const d = y.getImageData(0, 0, n, n).data,
      g = [];
    let sat = 0;
    for (let i = 0; i < d.length; i += 4) {
      g.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
      sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    }
    g.sort((a, b) => a - b);
    const m = g[g.length >> 1];
    return !(m > 90 && g[(g.length / 10) | 0] / m > 0.81 && sat / g.length < 32);
  }
  const pics = {},
    gray = new Map(),
    jobs = new Map(),
    masks = new Map(),
    keep = (m, k, v, n) => {
      m.delete(k);
      m.set(k, v);
      if (m.size > n) m.delete(m.keys().next().value);
      return v;
    };
  function picOf(id) {
    if (pics[id]) return pics[id].ok ? pics[id] : null;
    const a = A[id];
    if (!a) return null;
    const i = (pics[id] = new Image());
    i.onload = () => {
      i.ok = true;
      change();
      renderMask();
    };
    i.src = a.src;
    return null;
  }
  function pixels(id, res, box, by8) {
    const k = [id, res, box, by8].join();
    if (gray.has(k)) return gray.get(k);
    const i = picOf(id);
    if (!i) return null;
    const W = i.naturalWidth,
      H = i.naturalHeight,
      w = (box[2] - box[0]) * W,
      h = (box[3] - box[1]) * H,
      q = Math.min(by8 ? 3 : 1, res / Math.max(w, h)),
      r = (v) => (by8 ? Math.max(4, Math.round((v * q) / 8)) * 8 : Math.max(4, Math.round(v * q))),
      c = document.createElement('canvas');
    c.width = r(w);
    c.height = r(h);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(i, box[0] * W, box[1] * H, w, h, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data,
      g = new Uint8Array(c.width * c.height);
    for (let p = 0; p < g.length; p++) g[p] = d[4 * p] * 0.299 + d[4 * p + 1] * 0.587 + d[4 * p + 2] * 0.114;
    return keep(gray, k, { w: c.width, h: c.height, g, c }, 12);
  }
  // Runs a slow job once. Gives undefined while it runs and null if it failed
  function job(k, f) {
    if (jobs.has(k)) return jobs.get(k);
    keep(jobs, k, undefined, 24);
    f()
      .then(
        (v) => v,
        (e) => {
          note(
            e.message === 'network'
              ? loc(
                  'The drawing model could not be loaded. Check your connection, then change the rendering to try again.',
                )
              : loc(
                  'The sketch and the cut-out need the browser’s graphics acceleration (WebGL). Meanwhile, the picture is drawn with hatching.',
                ),
            0,
          );
          return null;
        },
      )
      .then((v) => {
        keep(jobs, k, v, 24);
        change();
        renderMask();
      });
  }
  // Subject of the photo with the brush corrections, as a canvas whose opacity is the mask
  function mask(o) {
    const i = picOf(o.asset);
    if (!i) return undefined;
    const m = job('s' + o.asset, () => ML.subject(i));
    if (!m || !o.fix?.length) return m;
    const k = o.asset + JSON.stringify(o.fix);
    if (masks.has(k)) return masks.get(k);
    const c = document.createElement('canvas');
    c.width = m.width;
    c.height = m.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(m, 0, 0);
    for (const s of o.fix) dab(x, s, c.width, c.height);
    return keep(masks, k, c, 6);
  }
  function dab(x, s, w, h) {
    x.save();
    x.globalCompositeOperation = s.k ? 'source-over' : 'destination-out';
    x.lineCap = x.lineJoin = 'round';
    x.lineWidth = s.r * 2 * w;
    x.beginPath();
    for (let i = 0; i < s.p.length; i += 2) i ? x.lineTo(s.p[i] * w, s.p[i + 1] * h) : x.moveTo(s.p[0] * w, s.p[1] * h);
    if (s.p.length === 2) x.lineTo(s.p[0] * w + 0.01, s.p[1] * h);
    x.stroke();
    x.restore();
  }
  function maskBox(c) {
    const { width: w, height: h } = c,
      d = c.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1;
    for (let i = 3, p = 0; i < d.length; i += 4, p++)
      if (d[i] > 127) {
        const x = p % w,
          y = (p / w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    if (x1 - x0 < 4 || y1 - y0 < 4) return FULL;
    const r = (v) => Math.round(clamp(v, 0, 1) * 1e3) / 1e3;
    return [r(x0 / w - 0.02), r(y0 / h - 0.02), r((x1 + 1) / w + 0.02), r((y1 + 1) / h + 0.02)];
  }
  // Changes the visible part of the photo without moving the drawing on the sheet
  function recrop(o, n) {
    const c = o.crop || FULL,
      X = o.w / (c[2] - c[0]),
      Y = o.h / (c[3] - c[1]),
      dx = ((n[0] + n[2] - (c[0] + c[2])) / 2) * X,
      dy = ((n[1] + n[3] - (c[1] + c[3])) / 2) * Y,
      a = ((o.rot || 0) * Math.PI) / 180;
    o.x = +(o.x + dx * Math.cos(a) - dy * Math.sin(a)).toFixed(2);
    o.y = +(o.y + dx * Math.sin(a) + dy * Math.cos(a)).toFixed(2);
    o.w = +(X * (n[2] - n[0])).toFixed(2);
    o.h = +(Y * (n[3] - n[1])).toFixed(2);
    o.crop = n;
  }
  // The crop follows the subject once it is known. This is not a step of its own in the history
  function autoCrop() {
    for (const o of S.objs) {
      if (o.type !== 'image' || !o.cut || o.crop) continue;
      const m = mask(o);
      if (!m) continue;
      commit(true);
      recrop(o, maskBox(m));
      if (fresh.delete(o.id)) {
        const { x, y, w, h } = place(o.h / o.w);
        Object.assign(o, { x, y, w, h });
      }
      shot = JSON.stringify(S);
      save();
      syncProps();
    }
  }
  function picture(o) {
    const m = o.cut ? mask(o) : null;
    if (m === undefined || (m && !o.crop)) return null;
    const sk = o.mode === 'sketch',
      box = o.crop || FULL,
      im = pixels(o.asset, sk ? o.fine : o.res, box, sk);
    if (!im) return null;
    const r = { w: im.w, h: im.h, g: im.g };
    if (sk) {
      const e = job('l' + [o.asset, o.fine, box].join(), () => ML.lines(im.c));
      if (e === undefined) return null;
      r.e = e;
    }
    if (m) {
      const c = document.createElement('canvas');
      c.width = im.w;
      c.height = im.h;
      const x = c.getContext('2d', { willReadFrequently: true }),
        W = m.width,
        H = m.height;
      x.imageSmoothingQuality = 'high';
      x.drawImage(m, box[0] * W, box[1] * H, (box[2] - box[0]) * W, (box[3] - box[1]) * H, 0, 0, im.w, im.h);
      const d = x.getImageData(0, 0, im.w, im.h).data;
      r.m = new Uint8Array(im.w * im.h);
      for (let i = 0; i < r.m.length; i++) r.m[i] = d[4 * i + 3];
    }
    return r;
  }

  // ---------- object -> strokes centred on (0,0) ----------
  const cache = new Map(),
    CLOSED = ['rect', 'ellipse', 'star', 'heart'];
  function geo(o) {
    const { x, y, rot, pen, id, name, ...k } = o,
      key = JSON.stringify(k);
    if (cache.has(key)) return cache.get(key);
    let ps = [],
      w = o.w,
      h = o.h,
      extra = {},
      wait = false;
    if (o.type === 'text') {
      let t;
      if (isTraced(o.font)) {
        const r = traceText(o);
        if (r) {
          const k = o.size / r.cap;
          ps = r.ps.map((p) => p.map((q) => [q[0] * k, q[1] * k]));
          t = { polys: o.mode === 'center' ? ps : C.shape(ps, o, 'evenodd') };
        }
      } else {
        const f = font(o.font);
        if (f) t = C.text(f, o);
      }
      if (!t) wait = true;
      else {
        const b = C.bounds(t.polys) || [0, 0, 10, o.size];
        ps = t.polys.map((p) => p.map((q) => [q[0] - (b[0] + b[2]) / 2, q[1] - (b[1] + b[3]) / 2]));
        w = b[2] - b[0];
        h = b[3] - b[1];
        extra.missing = t.missing;
      }
    } else if (o.type === 'shape') {
      ps = C.unitShape(o.kind).ps.map((p) => p.map((q) => [q[0] * w, q[1] * h]));
      if (CLOSED.includes(o.kind)) ps = C.shape(ps, o);
    } else if (o.type === 'draw') ps = o.p.map((p) => p.map((q) => [q[0] * w, q[1] * h]));
    else if (o.type === 'svg') {
      const a = A[o.asset];
      if (a)
        for (const i of a.items) {
          const s = i.s.map((s) => s.p.map((q) => [(q[0] / a.w - 0.5) * w, (q[1] / a.h - 0.5) * h]));
          if (i.f && o.mode !== 'line') ps.push(...C.shape(s, o, i.e ? 'evenodd' : 'nonzero'));
          else
            s.forEach((p, j) => {
              const c = i.s[j].c,
                u = p[0],
                v = p[p.length - 1];
              ps.push(c && Math.hypot(u[0] - v[0], u[1] - v[1]) > 0.01 ? [...p, u] : p);
            });
        }
    } else if (o.type === 'image') {
      if (drag?.t === 'size' && drag.o === o && drag.g) {
        const f = w / drag.g.w;
        return { ...drag.g, w, h, ps: drag.g.ps.map((p) => p.map((c) => [c[0] * f, c[1] * f])) };
      }
      const im = picture(o);
      if (!im) wait = true;
      else {
        const q = w / im.w,
          r = h / im.h,
          sk = im.e,
          u = sk ? { ...o, min: clamp(o.short / q, 3, 80) } : o.mode === 'sketch' ? { ...o, mode: 'tone' } : o;
        ps = C.trace(im, u, q).map((p) =>
          C.simplify(
            p.map((c) => [(c[0] - im.w / 2) * q, (c[1] - im.h / 2) * r]),
            0.04,
          ),
        );
      }
    }
    const g = { ps, w: Math.max(w || 1, 1), h: Math.max(h || 1, 1), wait, ...extra };
    if (!wait) {
      cache.set(key, g);
      if (cache.size > 80) cache.delete(cache.keys().next().value);
    }
    return g;
  }
  const world = (o) => {
    const g = geo(o),
      a = ((o.rot || 0) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    return g.ps.map((p) => p.map((q) => [o.x + q[0] * c - q[1] * s, o.y + q[0] * s + q[1] * c]));
  };

  // ---------- tool path ----------
  let planT = 0,
    stale = true,
    waiting = loc('Preparing the drawing…');
  ML.onprogress = (p) => {
    waiting = p < 1 ? loc('Loading the drawing model, {0}%', Math.round(p * 100)) : loc('Preparing the drawing…');
    if (P?.wait) $('stat').textContent = waiting;
  };
  function change() {
    stale = true;
    draw();
    clearTimeout(planT);
    planT = setTimeout(compute, 140);
  }
  function compute() {
    autoCrop();
    const t = { pens: [], cut: 0, wait: false, missing: new Set(), n: 0, len: 0, time: 0 };
    for (const o of S.objs) {
      const g = geo(o);
      if (g.wait) t.wait = true;
      (g.missing || []).forEach((c) => t.missing.add(c));
    }
    INK.forEach((k, i) => {
      const os = S.objs.filter((o) => o.pen === i);
      if (!os.length) return;
      const r = C.plan(os.flatMap(world), S.sheet, S.pen);
      t.cut += r.cut;
      if (!r.strokes.length) return;
      const L = r.strokes.reduce((a, p) => a + C.len(p), 0),
        T = C.duration(r.strokes, S.pen);
      t.pens.push({ i, strokes: r.strokes, time: T });
      t.n += r.strokes.length;
      t.len += L;
      t.time += T;
    });
    const seq = [];
    let at = 0,
      last = null;
    for (const p of t.pens)
      for (const s of p.strokes) {
        if (last) at += Math.hypot(s[0][0] - last[0], s[0][1] - last[1]);
        const L = C.len(s);
        seq.push({ s, i: p.i, a: at, b: at + L });
        at += L;
        last = s[s.length - 1];
      }
    t.seq = seq;
    t.total = at;
    P = t;
    stale = t.wait;
    const m = mins(t.time);
    $('stat').textContent = t.wait
      ? waiting
      : t.n
        ? locn(
            t.n,
            '{0} stroke, {1} m to draw, about {2}',
            '{0} strokes, {1} m to draw, about {2}',
            num2(t.len / 1000, 2),
            m,
          )
        : loc('The sheet is empty.');
    if (t.missing.size) warn(loc('Missing from this font: {0}', [...t.missing].join(' ')));
    else if (t.cut)
      warn(
        locn(
          t.cut,
          '{0} stroke goes beyond the drawing area and will be cut.',
          '{0} strokes go beyond the drawing area and will be cut.',
        ),
      );
    else if (warned) note('');
    steps();
    draw();
  }

  // ---------- drawing the bed ----------
  const cv = $('cv'),
    cx = cv.getContext('2d');
  let V = { k: 2, x: 0, y: 0 },
    live = null,
    guide = null;
  const size = () => {
    const w = cv.clientWidth,
      h = cv.clientHeight,
      d = Math.min(devicePixelRatio || 1, 2);
    if (!w) return;
    cv.width = w * d;
    cv.height = h * d;
    cx.setTransform(d, 0, 0, d, 0, 0);
    const top = Math.max(214, S.sheet.y + S.sheet.h + 8),
      k = Math.min(w / 272, h / (top + 8));
    V = { k, x: (w - 256 * k) / 2, y: (h - (top + 8) * k) / 2 + top * k, w, h };
    draw();
  };
  const bx = (x) => V.x + x * V.k,
    by = (y) => V.y - y * V.k,
    sx = (x) => bx(S.sheet.x + x),
    sy = (y) => by(S.sheet.y + S.sheet.h - y);
  const toSheet = (e) => {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left - V.x) / V.k - S.sheet.x, S.sheet.h + S.sheet.y - (V.y - (e.clientY - r.top)) / V.k];
  };
  const line = (p, n) => {
    cx.beginPath();
    cx.moveTo(sx(p[0][0]), sy(p[0][1]));
    for (let i = 1; i < (n || p.length); i++) cx.lineTo(sx(p[i][0]), sy(p[i][1]));
  };
  function draw() {
    if (!V.w) return;
    const { w, h, k } = V,
      s = S.sheet;
    cx.clearRect(0, 0, w, h);
    cx.lineJoin = cx.lineCap = 'round';
    cx.setLineDash([]);
    cx.fillStyle = '#2f3448';
    cx.beginPath();
    cx.roundRect(bx(-3), by(259), 262 * k, 262 * k, 6 * k);
    cx.fill();
    cx.fillStyle = '#ffffff14';
    const R = C.reach(S.pen);
    cx.fillRect(bx(-3), by(259), 262 * k, (259 - R) * k);
    if (by(R) > 19) {
      cx.fillStyle = '#c9cfe8';
      cx.font = '500 13px "Schibsted Grotesk",sans-serif';
      cx.textAlign = 'center';
      cx.fillText(loc('Out of the pen’s reach'), bx(128), by(R) - 9);
    }
    cx.fillStyle = '#fff';
    cx.fillRect(sx(0), sy(0), s.w * k, s.h * k);
    const a = C.area(s, S.pen);
    cx.strokeStyle = '#c4cae0';
    cx.lineWidth = 1;
    cx.setLineDash([4, 4]);
    cx.strokeRect(sx(a[0]), sy(a[1]), (a[2] - a[0]) * k, (a[3] - a[1]) * k);
    cx.setLineDash([]);
    const lw = Math.max(0.7, S.pen.tip * k);
    if (sim < 1 && P && !drag) {
      const at = sim * P.total;
      let tip = null;
      cx.lineWidth = lw;
      for (const q of P.seq) {
        cx.strokeStyle = INK[q.i][0];
        if (q.a >= at) {
          cx.globalAlpha = 0.13;
          line(q.s);
          cx.stroke();
          continue;
        }
        cx.globalAlpha = 1;
        if (q.b <= at) {
          line(q.s);
          cx.stroke();
          tip = q.s[q.s.length - 1];
          continue;
        }
        let d = q.a,
          i = 1;
        while (i < q.s.length) {
          const L = Math.hypot(q.s[i][0] - q.s[i - 1][0], q.s[i][1] - q.s[i - 1][1]);
          if (d + L > at) {
            const f = (at - d) / L;
            tip = [q.s[i - 1][0] + f * (q.s[i][0] - q.s[i - 1][0]), q.s[i - 1][1] + f * (q.s[i][1] - q.s[i - 1][1])];
            break;
          }
          d += L;
          i++;
        }
        line([...q.s.slice(0, i), tip]);
        cx.stroke();
        cx.globalAlpha = 0.13;
        line([tip, ...q.s.slice(i)]);
        cx.stroke();
      }
      cx.globalAlpha = 1;
      if (tip) {
        cx.fillStyle = '#ff6a2b';
        cx.strokeStyle = '#fff';
        cx.lineWidth = 2;
        cx.beginPath();
        cx.arc(sx(tip[0]), sy(tip[1]), 7, 0, 7);
        cx.fill();
        cx.stroke();
      }
    } else {
      const sheet = () => {
        for (const o of S.objs) {
          cx.strokeStyle = INK[o.pen][0];
          for (const p of world(o)) {
            line(p);
            cx.stroke();
          }
        }
      };
      cx.lineWidth = lw;
      // Faint: everything on the sheet. Strong: the strokes exactly as they are in the files, once they are computed
      cx.globalAlpha = 0.22;
      sheet();
      cx.globalAlpha = 1;
      if (P && !stale && !drag)
        for (const q of P.seq) {
          cx.strokeStyle = INK[q.i][0];
          line(q.s);
          cx.stroke();
        }
      else {
        cx.save();
        cx.beginPath();
        cx.rect(sx(a[0]), sy(a[1]), Math.max(0, a[2] - a[0]) * k, Math.max(0, a[3] - a[1]) * k);
        cx.clip();
        sheet();
        cx.restore();
      }
    }
    for (const o of S.objs)
      if (o.type === 'image' && pics[o.asset]?.ok && geo(o).wait) {
        const i = pics[o.asset],
          c = o.crop || FULL,
          W = i.naturalWidth,
          H = i.naturalHeight;
        cx.save();
        cx.globalAlpha = 0.3;
        cx.translate(sx(o.x), sy(o.y));
        cx.rotate(((o.rot || 0) * Math.PI) / 180);
        cx.drawImage(
          i,
          c[0] * W,
          c[1] * H,
          (c[2] - c[0]) * W,
          (c[3] - c[1]) * H,
          (-o.w / 2) * k,
          (-o.h / 2) * k,
          o.w * k,
          o.h * k,
        );
        cx.restore();
      }
    if ($('air').checked && P) {
      cx.strokeStyle = '#ff6a2b';
      cx.lineWidth = 1;
      let l = null;
      for (const q of P.seq) {
        if (l) {
          line([l, q.s[0]]);
          cx.stroke();
        }
        l = q.s[q.s.length - 1];
      }
    }
    if (live) {
      cx.strokeStyle = INK[S.objs.find((o) => o.id === sel)?.pen ?? 1][0];
      cx.lineWidth = lw;
      for (const p of live) {
        line(p);
        cx.stroke();
      }
    }
    if (guide) {
      cx.strokeStyle = '#ff6a2b';
      cx.lineWidth = 1;
      if (guide[0]) {
        line([
          [s.w / 2, 0],
          [s.w / 2, s.h],
        ]);
        cx.stroke();
      }
      if (guide[1]) {
        line([
          [0, s.h / 2],
          [s.w, s.h / 2],
        ]);
        cx.stroke();
      }
    }
    const o = cur();
    if (o && mode === 'sel' && sim >= 1) {
      const H = handles(o);
      cx.strokeStyle = '#ff6a2b';
      cx.lineWidth = 1.5;
      cx.beginPath();
      H.box.forEach((p, i) => (i ? cx.lineTo(...p) : cx.moveTo(...p)));
      cx.closePath();
      cx.stroke();
      cx.beginPath();
      cx.moveTo(...H.top);
      cx.lineTo(...H.rot);
      cx.stroke();
      cx.fillStyle = '#fff';
      for (const p of H.box) {
        cx.beginPath();
        cx.rect(p[0] - 6, p[1] - 6, 12, 12);
        cx.fill();
        cx.stroke();
      }
      cx.beginPath();
      cx.arc(...H.rot, 7, 0, 7);
      cx.fill();
      cx.stroke();
    }
  }
  function handles(o) {
    const g = geo(o),
      a = ((o.rot || 0) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a),
      X = g.w / 2 + 5 / V.k,
      Y = g.h / 2 + 5 / V.k,
      f = (x, y) => [sx(o.x + x * c - y * s), sy(o.y + x * s + y * c)];
    return { box: [f(-X, -Y), f(X, -Y), f(X, Y), f(-X, Y)], top: f(0, -Y), rot: f(0, -Y - 24 / V.k) };
  }
  const hit = (o, q) => {
    const g = geo(o),
      a = (-(o.rot || 0) * Math.PI) / 180,
      x = q[0] - o.x,
      y = q[1] - o.y,
      m = 8 / V.k;
    return (
      Math.abs(x * Math.cos(a) - y * Math.sin(a)) < g.w / 2 + m &&
      Math.abs(x * Math.sin(a) + y * Math.cos(a)) < g.h / 2 + m
    );
  };

  // ---------- pointer ----------
  let drag = null;
  cv.onpointerdown = (e) => {
    if (e.button) return;
    const q = toSheet(e),
      r = cv.getBoundingClientRect(),
      m = [e.clientX - r.left, e.clientY - r.top],
      near = (p) => Math.hypot(p[0] - m[0], p[1] - m[1]) < (e.pointerType === 'mouse' ? 12 : 22);
    cv.setPointerCapture(e.pointerId);
    if (sim < 1) {
      playing = false;
      setSim(1);
    }
    if (mode === 'draw') {
      live = live || [];
      live.push([q]);
      drag = { t: 'ink' };
      return;
    }
    const o = cur();
    if (o) {
      const H = handles(o);
      if (near(H.rot)) return (drag = { t: 'rot', o });
      if (H.box.some(near))
        return (drag = {
          t: 'size',
          o,
          g: geo(o).wait ? null : geo(o),
          d: Math.max(1, Math.hypot(q[0] - o.x, q[1] - o.y)),
          b: { ...o },
        });
    }
    const h = o && hit(o, q) ? o : [...S.objs].reverse().find((p) => hit(p, q));
    if (h?.id !== sel) {
      sel = h ? h.id : null;
      tab = null;
      query = '';
      ui();
    }
    if (h) drag = { t: 'move', o: h, dx: h.x - q[0], dy: h.y - q[1] };
    draw();
  };
  cv.onpointermove = (e) => {
    if (!drag) return;
    const q = toSheet(e),
      o = drag.o;
    if (drag.t === 'ink') {
      const p = live[live.length - 1];
      for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const z = toSheet(c),
          l = p[p.length - 1];
        if (Math.hypot(z[0] - l[0], z[1] - l[1]) > 0.25) p.push(z);
      }
      draw();
      return;
    }
    if (drag.t === 'move') {
      o.x = q[0] + drag.dx;
      o.y = q[1] + drag.dy;
      const s = 5 / V.k;
      guide = [Math.abs(o.x - S.sheet.w / 2) < s, Math.abs(o.y - S.sheet.h / 2) < s];
      if (guide[0]) o.x = S.sheet.w / 2;
      if (guide[1]) o.y = S.sheet.h / 2;
      o.x = +o.x.toFixed(2);
      o.y = +o.y.toFixed(2);
    }
    if (drag.t === 'rot') {
      let a = (Math.atan2(q[0] - o.x, o.y - q[1]) * 180) / Math.PI;
      const n = Math.round(a / 45) * 45;
      o.rot = Math.abs(a - n) < 4 ? n : Math.round(a);
    }
    if (drag.t === 'size') {
      const b = drag.b;
      let f = Math.hypot(q[0] - o.x, q[1] - o.y) / drag.d;
      if (o.type === 'text') o.size = +clamp(b.size * f, 2, 150).toFixed(1);
      else {
        f = Math.max(f, 3 / b.w, 3 / b.h);
        f = Math.min(f, 400 / b.w, 400 / b.h);
        o.w = +(b.w * f).toFixed(1);
        o.h = +(b.h * f).toFixed(1);
      }
    }
    change();
  };
  cv.onpointerup = cv.onpointercancel = () => {
    if (!drag) return;
    const t = drag.t;
    drag = null;
    guide = null;
    if (t === 'ink') {
      const p = live[live.length - 1];
      if (p.length < 2) p.push([p[0][0] + 0.15, p[0][1]]);
      live[live.length - 1] = C.simplify(C.smooth(p, 2), 0.06);
      draw();
      return;
    }
    syncProps();
    commit(true);
    change();
  };
  function endInk() {
    if (live?.length) {
      const b = C.bounds(live),
        w = Math.max(b[2] - b[0], 0.2),
        h = Math.max(b[3] - b[1], 0.2),
        r = (v) => Math.round(v * 1e4) / 1e4,
        x = (b[0] + b[2]) / 2,
        y = (b[1] + b[3]) / 2,
        ps = live.map((p) => p.map((q) => [r((q[0] - x) / w), r((q[1] - y) / h)]));
      live = null;
      setMode('sel');
      addObj({
        type: 'draw',
        name: loc('Drawing'),
        x,
        y,
        w: +w.toFixed(2),
        h: +h.toFixed(2),
        rot: 0,
        pen: inkPen,
        p: ps,
      });
    } else setMode('sel');
  }
  let inkPen = 1;
  const setMode = (m) => {
    mode = m;
    cv.classList.toggle('pen', m === 'draw');
    const b = document.querySelector('[data-a=draw]');
    b.setAttribute('aria-pressed', m === 'draw');
    b.textContent = m === 'draw' ? loc('Done') : loc('Draw');
    if (m === 'draw') {
      inkPen = cur()?.pen ?? 1;
      sel = null;
      live = null;
      ui();
      note(loc('Draw on the sheet, then press Done.'), 0);
    } else note('');
    draw();
  };

  // ---------- panel ----------
  const num = (k, l, v, a, b, st, u = '') =>
    `<label class="f" for="${k}"><span>${l}${u ? ' (' + u + ')' : ''}</span><input type="number" id="${k}" data-k="${k}" value="${+(+v).toFixed(2)}" min="${a}" max="${b}" step="${st}"></label>`;
  const rng = (k, l, v, a, b, st, u = '', cls = 'w') =>
    `<label class="f ${cls}" for="${k}"><span>${l}<output>${num2(v, 2)}${u}</output></span><input type="range" id="${k}" data-k="${k}" data-u="${u}" value="${v}" min="${a}" max="${b}" step="${st}"></label>`;
  const seg = (k, l, v, os) =>
    `<div class="f w"><span>${l}</span><div class="seg" role="group" aria-label="${l}">${os.map(([x, t]) => `<button data-s="${k}" data-v="${x}" aria-pressed="${x == v}">${t}</button>`).join('')}</div></div>`;
  const pick = (k, l, v, os) =>
    `<label class="f w" for="${k}"><span>${l}</span><select id="${k}" data-k="${k}">${os.map(([x, t]) => `<option value="${x}"${x == v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const NAMES = { text: loc('Text'), shape: loc('Shape'), draw: loc('Drawing'), svg: 'SVG', image: loc('Picture') };
  const title = (o) =>
    o.type === 'text'
      ? o.text.trim().split('\n').join(' ') || loc('Empty text')
      : o.type === 'shape'
        ? loc(C.SHAPES[o.kind][0])
        : o.name || NAMES[o.type];
  const FILL = [
    ['line', loc('Outline')],
    ['fill', loc('Hatching')],
    ['both', loc('Both')],
  ];
  const fillUI = (o) =>
    seg('o.mode', loc('Fill'), o.mode, FILL) +
    (o.mode === 'line'
      ? ''
      : rng('o.gap', loc('Hatch spacing'), o.gap, 0.3, 5, 0.1, ' mm') +
        rng('o.angle', loc('Hatch angle'), o.angle, -90, 90, 5, '°'));
  function list() {
    $('list').innerHTML = [...S.objs]
      .reverse()
      .map(
        (o) =>
          `<li class="${o.id === sel ? 'on' : ''}"><i style="background:${INK[o.pen][0]}"></i><button class="n" data-sel="${o.id}">${esc(title(o))}</button><button data-dup="${o.id}">${loc('Duplicate')}</button><button data-del="${o.id}">${loc('Delete')}</button></li>`,
      )
      .join('');
  }
  const TABS = [
    ['gf', 'Google Fonts'],
    ['sys', /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Mac' : loc('System')],
    ['one', loc('Single line')],
  ];
  let tab = null,
    query = '';
  const srcOf = (id) => (isTraced(id) ? id.split(':')[0] : 'one'),
    midFont = (id) => (isTraced(id) ? fam(id).m : 'line');
  function fontRows(o) {
    const q = query.trim().toLowerCase(),
      say = esc((o.text.trim().split('\n')[0] || loc('Preview')).slice(0, 22)),
      has = (n) => !q || n.toLowerCase().includes(q);
    if (tab === 'one') {
      const own = Object.values(A)
          .filter((a) => a.t === 'font')
          .map((a) => a.font),
        b = (f) =>
          `<button data-font="${f.id}" aria-pressed="${f.id === o.font}" title="${esc(f.name)}">${f.d ? `<svg viewBox="0 0 ${f.w} ${f.h}" style="height:${clamp(f.h * 1.35, 15, 30)}px" role="img" aria-label="${esc(f.name)}"><path d="${f.d}"/></svg>` : esc(f.name)}</button>`;
      return (
        (own.length
          ? '<h3>' +
            loc('Imported fonts') +
            '</h3>' +
            own
              .filter((f) => has(f.name))
              .map(b)
              .join('')
          : '') +
        '<h3>' +
        loc('Made for pens, one pass per letter') +
        '</h3>' +
        index
          .filter((f) => f.kind === 'stroke' && has(f.name))
          .map(b)
          .join('')
      );
    }
    const row = (f, c = '') => {
        const id = tab + ':' + f.n;
        return `<button data-cat="${esc(c)}" data-font="${esc(id)}" aria-pressed="${id === o.font}"><span style="font-family:'${esc(f.n)}';font-weight:${f.w}">${say}</span><small>${esc(f.n)}</small></button>`;
      },
      all = tab === 'sys' ? system() : LIB.gf;
    let h = Object.entries(all)
      .map(([c, l]) => {
        l = l.filter((f) => has(f.n));
        return l.length ? `<h3 data-cat="${esc(c)}">${loc(c)}</h3>${l.map((f) => row(f, c)).join('')}` : '';
      })
      .join('');
    const name = cleanName(
        tab === 'gf' && query === query.toLowerCase() ? query.replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : query,
      ),
      known = Object.values(all)
        .flat()
        .some((f) => f.n.toLowerCase() === name.toLowerCase());
    if (name.length > 1 && !known) {
      if (tab === 'gf')
        h += `<button data-font="gf:${esc(name)}"><span>${loc('Load “{0}”', esc(name))}</span><small>Google Fonts</small></button>`;
      else
        h += installed(name)
          ? row({ n: name, w: 400 })
          : `<p>${loc('“{0}” is not installed, or the browser does not show it.', esc(name))}</p>`;
    }
    return h || '<p>' + loc('No font found here. Try Google Fonts.') + '</p>';
  }
  let eye = null;
  function watch() {
    eye?.disconnect();
    const e = $('fonts');
    if (!e || tab !== 'gf') return;
    eye = new IntersectionObserver(
      (es) => {
        for (const x of es) {
          const c = x.target.dataset.cat;
          if (!x.isIntersecting || !LIB.gf[c] || seen[c]) continue;
          seen[c] = 1;
          sheetLink(gurl(LIB.gf[c]), null, () => LIB.gf[c].forEach((f) => sheetLink(gurl([f]))));
        }
      },
      { root: e, rootMargin: '300px' },
    );
    e.querySelectorAll('[data-cat]').forEach((x) => eye.observe(x));
  }
  function fontUI(o) {
    tab ??= srcOf(o.font) === 'sys' ? 'sys' : 'gf';
    return `<div class="f w"><span>${loc('Font')}</span><div class="seg" role="group" aria-label="${loc('Font source')}">${TABS.map(([k, t]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${t}</button>`).join('')}</div><input id="fq" placeholder="${tab === 'gf' ? loc('Search, or exact name on Google Fonts') : tab === 'sys' ? loc('Search, or name of an installed font') : loc('Search')}" aria-label="${loc('Search for a font')}" value="${esc(query)}" autocomplete="off" spellcheck="false"><div id="fonts">${fontRows(o)}</div></div>${tab === 'one' ? '<button class="w" data-a="font">' + loc('Import a font (.ttf, .otf)') + '</button>' : ''}`;
  }
  const letterUI = (o) =>
    seg('o.mode', loc('Letter style'), o.mode, [['center', loc('Centre line')], ...FILL]) +
    (o.mode === 'fill' || o.mode === 'both'
      ? rng('o.gap', loc('Hatch spacing'), o.gap, 0.3, 5, 0.1, ' mm') +
        rng('o.angle', loc('Hatch angle'), o.angle, -90, 90, 5, '°')
      : '') +
    [
      ['bold', loc('Bold')],
      ['ital', loc('Italic')],
    ]
      .map(
        ([k, t]) =>
          `<label for="o.${k}" class="ck"><input type="checkbox" id="o.${k}" data-k="o.${k}"${o[k] ? ' checked' : ''}>${t}</label>`,
      )
      .join('');
  const box = (k, t, v) =>
    `<label class="ck" for="${k}"><input type="checkbox" id="${k}" data-k="${k}"${v ? ' checked' : ''}>${t}</label>`;
  let brush = 0,
    bsize = 5;
  const imageUI = (o) => {
    const m = o.mode,
      sk = m === 'sketch',
      a = A[o.asset] || { w: 4, h: 3 };
    return (
      pick('o.mode', loc('Rendering'), m, [
        ['sketch', loc('Line sketch, for a photo')],
        ['tone', loc('Cross-hatching, for a photo')],
        ['waves', loc('Waves, for a photo')],
        ['contours', loc('Area outlines')],
        ['centerline', loc('Centre line, for a line drawing')],
      ]) +
      (sk
        ? rng('o.detail', loc('Details'), o.detail, 0, 1, 0.05) +
          seg('o.fine', loc('Resolution'), o.fine, [
            [480, loc('Coarse')],
            [720, loc('Normal')],
            [960, loc('Fine')],
          ]) +
          rng('o.short', loc('Skip strokes shorter than'), o.short, 0.5, 10, 0.5, ' mm') +
          rng('o.shade', loc('Hatched shading'), o.shade, 0, 3, 1) +
          (o.shade ? rng('o.gap', loc('Hatch spacing'), o.gap, 0.4, 4, 0.1, ' mm') : '')
        : rng('o.thr', m === 'centerline' ? loc('Line threshold') : loc('Threshold'), o.thr, 0, 1, 0.01) +
          rng('o.res', loc('Resolution'), o.res, 120, 800, 20, ' px') +
          (m === 'tone' || m === 'contours'
            ? rng('o.levels', m === 'tone' ? loc('Hatch directions') : loc('Levels'), o.levels, 1, 4, 1)
            : '') +
          (m === 'tone' || m === 'waves'
            ? rng('o.gap', loc('Line spacing'), o.gap, 0.4, 4, 0.1, ' mm')
            : rng('o.min', loc('Skip small strokes'), o.min, 2, 40, 1, ' px')) +
          box('o.invert', loc('Swap light and dark'), o.invert)) +
      box('o.cut', loc('Cut out the subject'), o.cut) +
      (o.cut
        ? `<div class="f w"><span>${loc('Brush over the photo to correct it')}</span><canvas id="mk" width="720" height="${Math.round((720 * a.h) / a.w)}" aria-label="${loc('Photo with its subject cut out. Paint to keep or remove an area.')}"></canvas><div class="seg" role="group" aria-label="${loc('Brush')}">${[loc('Remove'), loc('Keep')].map((t, i) => `<button data-b="${i}" aria-pressed="${i === brush}">${t}</button>`).join('')}</div></div><label class="f w" for="bs"><span>${loc('Brush size')}</span><input type="range" id="bs" min="1" max="15" step=".5" value="${bsize}"></label>${o.fix?.length ? '<button class="w" data-a="unfix">' + loc('Clear my corrections') + '</button>' : ''}`
        : '') +
      (sk || o.cut
        ? '<small class="w">' + loc('The photo stays in your browser. It is not sent anywhere.') + '</small>'
        : '')
    );
  };
  // Preview of the cut-out: the photo in full on the subject, faded elsewhere
  let dabs = null;
  function renderMask() {
    const c = $('mk'),
      o = cur(),
      i = o && picOf(o.asset);
    if (!c || !i) return;
    const x = c.getContext('2d'),
      W = c.width,
      H = c.height,
      m = mask(o);
    x.clearRect(0, 0, W, H);
    if (m) {
      const t = document.createElement('canvas');
      t.width = W;
      t.height = H;
      const y = t.getContext('2d');
      y.drawImage(m, 0, 0, W, H);
      if (dabs) dab(y, dabs, W, H);
      y.globalCompositeOperation = 'source-in';
      y.drawImage(i, 0, 0, W, H);
      x.globalAlpha = 0.16;
      x.drawImage(i, 0, 0, W, H);
      x.globalAlpha = 1;
      x.drawImage(t, 0, 0);
    } else {
      x.globalAlpha = m === null ? 1 : 0.4;
      x.drawImage(i, 0, 0, W, H);
      x.globalAlpha = 1;
    }
  }
  const spotOn = (e) => {
    const r = $('mk').getBoundingClientRect(),
      f = (v, a, b) => Math.round(clamp((v - a) / b, 0, 1) * 1e3) / 1e3;
    return [f(e.clientX, r.left, r.width), f(e.clientY, r.top, r.height)];
  };
  $('props').addEventListener('pointerdown', (e) => {
    if (e.target.id !== 'mk' || e.button || !mask(cur())) return;
    e.target.setPointerCapture(e.pointerId);
    dabs = { k: brush, r: bsize / 100, p: spotOn(e) };
    renderMask();
  });
  $('props').addEventListener('pointermove', (e) => {
    if (!dabs) return;
    const q = spotOn(e),
      n = dabs.p.length;
    if (Math.hypot(q[0] - dabs.p[n - 2], q[1] - dabs.p[n - 1]) < 0.004) return;
    dabs.p.push(...q);
    renderMask();
  });
  for (const t of ['pointerup', 'pointercancel'])
    $('props').addEventListener(t, () => {
      if (!dabs) return;
      const o = cur(),
        first = !o.fix?.length;
      o.fix = [...(o.fix || []), dabs];
      dabs = null;
      fixed(o, first);
    });
  const fixed = (o, redo) => {
    const b = maskBox(mask(o));
    if (!o.crop || b.some((v, i) => Math.abs(v - o.crop[i]) > 0.008)) recrop(o, b);
    commit(true);
    if (redo) {
      const y = $('panel').scrollTop;
      props();
      $('panel').scrollTop = y;
    }
    syncProps();
    renderMask();
    change();
  };
  function props() {
    const o = cur(),
      e = $('props');
    e.hidden = !o;
    if (!o) return;
    let h = '';
    if (o.type === 'text') {
      const f = index.find((f) => f.id === o.font) || A[o.font]?.font;
      h = `<label class="f w" for="o.text"><span>${loc('Text')}</span><textarea id="o.text" data-k="o.text" rows="3">${esc(o.text)}</textarea></label>${fontUI(o)}${rng('o.size', loc('Capital height'), o.size, 2, 100, 0.5, ' mm')}${seg(
        'o.align',
        loc('Alignment'),
        o.align,
        [
          ['left', loc('Left')],
          ['center', loc('Centred')],
          ['right', loc('Right')],
        ],
      )}${rng('o.line', loc('Line height'), o.line, 0.6, 2.5, 0.05)}${rng('o.track', loc('Letter spacing'), o.track, -0.2, 1, 0.01)}${isTraced(o.font) ? letterUI(o) : f?.kind === 'outline' ? fillUI(o) : fonts[o.font] && C.isPoly(fonts[o.font]) ? `<label class="w" for="o.round" style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="o.round" data-k="o.round"${o.round === false ? '' : ' checked'}>${loc('Smooth the curves of the letters')}</label>` : ''}`;
    }
    if (o.type === 'shape')
      h =
        pick(
          'o.kind',
          loc('Shape'),
          o.kind,
          Object.entries(C.SHAPES).map(([k, v]) => [k, loc(v[0])]),
        ) + (CLOSED.includes(o.kind) ? fillUI(o) : '');
    if (o.type === 'svg' && A[o.asset]?.filled) h = fillUI(o);
    if (o.type === 'image') h = imageUI(o);
    h += `<div class="f w"><span>${loc('Pen')}</span><div class="ink">${INK.map((k, i) => `<button data-ink="${i}" style="--c:${k[0]}" aria-pressed="${o.pen === i}" aria-label="${k[1]}" title="${k[1]}"></button>`).join('')}</div></div>`;
    if (o.type !== 'text')
      h += num('o.w', loc('Width'), o.w, 1, 400, 1, 'mm') + num('o.h', loc('Height'), o.h, 1, 400, 1, 'mm');
    h +=
      num('o.x', loc('Centre X'), o.x, -200, 400, 1, 'mm') +
      num('o.y', loc('Centre Y'), o.y, -200, 400, 1, 'mm') +
      rng('o.rot', loc('Rotation'), o.rot, -180, 180, 1, '°') +
      `<button data-a="fit">${loc('Centre')}</button><button data-a="front">${loc('Bring to front')}</button>`;
    const y = $('fonts')?.scrollTop;
    e.innerHTML = `<h2>${NAMES[o.type]}</h2><div class="g2">${h}</div>`;
    if ($('fonts'))
      $('fonts').scrollTop =
        y ?? Math.max(0, ($('fonts').querySelector('[aria-pressed=true]')?.offsetTop || 0) - $('fonts').offsetTop - 60);
    watch();
    renderMask();
  }
  const syncProps = () => {
    const o = cur();
    if (!o) return;
    for (const k of ['x', 'y', 'w', 'h', 'rot', 'size']) {
      const e = $('o.' + k);
      if (e && k in o && document.activeElement !== e) {
        e.value = +(+o[k]).toFixed(1);
        const u = e.previousElementSibling?.querySelector('output');
        if (u) u.textContent = num2(o[k], 2) + (e.dataset.u || '');
      }
    }
  };
  function sheetUI() {
    const s = S.sheet;
    $('sheet').innerHTML = `<h2>${loc('Sheet')}</h2><div class="g2">${pick(
      's.f',
      loc('Format'),
      s.f,
      Object.entries(FMT).map(([k, v]) => [k, v[1] ? `${v[0]}, ${v[1]} × ${v[2]} mm` : v[0]]),
    )}${
      s.f === 'X'
        ? num('s.w', loc('Width'), s.w, 20, 256, 1, 'mm') + num('s.h', loc('Height'), s.h, 20, 256, 1, 'mm')
        : s.f === 'SQ'
          ? ''
          : seg('s.land', loc('Orientation'), s.land, [
              [true, loc('Landscape')],
              [false, loc('Portrait')],
            ])
    }${rng('s.m', loc('Margin'), s.m, 0, 30, 1, ' mm')}${num('s.x', loc('Left edge'), s.x, 0, 236, 1, 'mm')}${num('s.y', loc('Front edge'), s.y, 0, 200, 1, 'mm')}</div><p style="margin:12px 0 0"><small id="where"></small></p>`;
    where();
  }
  const where = () => {
    const s = S.sheet,
      lost = s.y + s.h - C.reach(S.pen);
    $('where').textContent =
      loc(
        'Place the sheet {0} mm from the left edge of the bed and {1} mm from its front edge. File 2 checks the position.',
        num2(s.x),
        num2(s.y),
      ) + (lost > s.m ? ' ' + loc('The top {0} mm of the sheet stay out of reach.', num2(lost)) : '');
  };
  function penUI() {
    const p = S.pen;
    $('pen').innerHTML =
      `<h2>${loc('Pen')}</h2><div class="g2">${rng('p.d', loc('Barrel diameter'), p.d, 7, 10.5, 0.1, ' mm')}${rng('p.tip', loc('Line width'), p.tip, 0.1, 2, 0.1, ' mm')}${rng('p.lift', loc('Pen lift between strokes'), p.lift, 3, 30, 1, ' mm')}</div><details><summary>${loc('Machine settings')}</summary><div class="g2">${num('p.vd', loc('Drawing speed'), p.vd, 5, 200, 5, 'mm/s')}${num('p.vt', loc('Travel speed'), p.vt, 20, 300, 10, 'mm/s')}${num('p.acc', loc('Acceleration'), p.acc, 200, 5000, 100, 'mm/s²')}${num('p.z', loc('Nozzle above the bed'), p.z, 4, 15, 0.5, 'mm')}<span></span>${num('p.ox', loc('X offset'), p.ox, -10, 10, 0.1, 'mm')}${num('p.oy', loc('Y offset'), p.oy, -10, 10, 0.1, 'mm')}</div><p style="margin:10px 0 0"><small>${loc('The offsets move the whole drawing, for when file 2 does not land 10 mm from the corner.')}</small></p></details>`;
  }
  function ui() {
    list();
    props();
    btns();
  }
  function all() {
    ui();
    sheetUI();
    penUI();
    $('pname').value = S.name;
  }
  const centre = () => {
    const s = S.sheet;
    s.x = Math.max(0, Math.round((256 - s.w) / 2));
    s.y = Math.max(0, Math.round((C.reach(S.pen) - s.h) / 2));
  };
  function resize(w, h) {
    const s = S.sheet,
      dx = (w - s.w) / 2,
      dy = (h - s.h) / 2;
    for (const o of S.objs) {
      o.x = +(o.x + dx).toFixed(2);
      o.y = +(o.y + dy).toFixed(2);
    }
    s.w = w;
    s.h = h;
    centre();
  }

  $('panel').addEventListener('input', (e) => {
    const t = e.target,
      k = t.dataset.k;
    if (t.id === 'pname') {
      S.name = t.value;
      commit();
      steps();
      return;
    }
    if (t.id === 'bs') {
      bsize = +t.value;
      return;
    }
    if (t.id === 'fq') {
      query = t.value;
      $('fonts').innerHTML = fontRows(cur());
      watch();
      return;
    }
    if (!k) return;
    const [g, f] = k.split('.'),
      O = { o: cur(), s: S.sheet, p: S.pen }[g];
    if (!O) return;
    let v =
      t.type === 'checkbox'
        ? t.checked
        : t.type === 'range'
          ? +t.value
          : t.type === 'number'
            ? parseFloat(t.value)
            : t.value;
    if (t.type === 'number') {
      if (!isFinite(v)) return;
      v = clamp(v, +t.min, +t.max);
    }
    const u = t.previousElementSibling?.querySelector?.('output');
    if (u) u.textContent = num2(v, 2) + (t.dataset.u || '');
    if (k === 's.f') {
      S.sheet.f = v;
      const F = FMT[v];
      if (F[1]) resize(...(S.sheet.land || v === 'SQ' ? [F[1], F[2]] : [F[2], F[1]]));
      sheetUI();
      size();
    } else if (k === 's.w' || k === 's.h') {
      resize(f === 'w' ? v : S.sheet.w, f === 'h' ? v : S.sheet.h);
      for (const q of ['x', 'y']) $('s.' + q).value = S.sheet[q];
      size();
    } else if (g === 'o' && (f === 'w' || f === 'h') && O.type !== 'shape') {
      const r = O.h / O.w;
      if (f === 'w') {
        O.w = v;
        O.h = +(v * r).toFixed(1);
        $('o.h').value = O.h;
      } else {
        O.h = v;
        O.w = +(v / r).toFixed(1);
        $('o.w').value = O.w;
      }
    } else O[f] = v;
    if (k === 'o.kind') {
      const r = C.unitShape(v).ratio;
      O.h = +(O.w * r).toFixed(1);
      props();
    }
    if (k === 'o.mode' || k === 'o.cut' || (k === 'o.shade' && (v === 0) === !!$('o.gap'))) {
      for (const [q, z] of jobs) if (z === null) jobs.delete(q);
      if (k === 'o.cut') {
        recrop(O, FULL);
        delete O.crop;
      }
      const y = $('panel').scrollTop;
      props();
      $('panel').scrollTop = y;
      $(k)?.focus();
    }
    if (k === 'o.text') list();
    if (g !== 'o') where();
    if (k === 's.y') size();
    commit();
    change();
  });
  $('panel').addEventListener('change', (e) => {
    if (e.target.type === 'number' && e.target.dataset.k) {
      const [g, f] = e.target.dataset.k.split('.'),
        O = { o: cur(), s: S.sheet, p: S.pen }[g];
      if (O) e.target.value = O[f];
    }
    commit(true);
  });
  $('panel').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset,
      o = cur();
    if (d.a === 'text') {
      const w = S.sheet;
      addObj({
        type: 'text',
        x: w.w / 2,
        y: w.h / 2,
        rot: 0,
        pen: o?.pen ?? 1,
        text: loc('Your text'),
        font: newFont(o),
        size: 15,
        align: 'center',
        line: 1.1,
        track: 0,
        mode: midFont(newFont(o)),
        gap: 0.6,
        angle: 45,
      });
      $('o.text').focus();
      $('o.text').select();
    } else if (d.a === 'draw') mode === 'draw' ? endInk() : setMode('draw');
    else if (d.a === 'shape') {
      const q = place(1),
        w = Math.min(60, q.w);
      addObj({
        type: 'shape',
        kind: 'star',
        ...q,
        w,
        h: +(w * C.unitShape('star').ratio).toFixed(1),
        mode: 'line',
        gap: 0.8,
        angle: 45,
      });
    } else if (d.a === 'image') $('fimg').click();
    else if (d.a === 'svg') $('fsvg').click();
    else if (d.a === 'font') $('ffont').click();
    else if (d.a === 'fit') {
      const a = C.area(S.sheet, S.pen);
      o.x = S.sheet.w / 2;
      o.y = S.sheet.h / 2;
      syncProps();
      commit(true);
      change();
    } else if (d.a === 'front') {
      S.objs = [...S.objs.filter((q) => q !== o), o];
      commit(true);
      ui();
      change();
    } else if (d.a === 'unfix') {
      delete o.fix;
      fixed(o, true);
    } else if (d.b) {
      brush = +d.b;
      b.parentNode.querySelectorAll('button').forEach((q) => q.setAttribute('aria-pressed', q === b));
    } else if (d.sel) {
      sel = d.sel;
      tab = null;
      query = '';
      ui();
      draw();
    } else if (d.dup) dup(d.dup);
    else if (d.del) del(d.del);
    else if (d.tab) {
      tab = d.tab;
      query = '';
      const y = $('panel').scrollTop;
      props();
      $('fonts').scrollTop = 0;
      $('panel').scrollTop = y;
    } else if (d.font) {
      const was = o.font;
      if (was !== d.font) back[d.font] = [was, o.mode];
      o.font = d.font;
      if (!isTraced(d.font)) {
        if (o.mode === 'center' || index.find((f) => f.id === d.font)?.kind === 'stroke') o.mode = 'line';
      } else if (!isTraced(was) || o.mode === midFont(was)) o.mode = midFont(d.font);
      lastFont = o.font;
      commit(true);
      ui();
      change();
    } else if (d.ink) {
      o.pen = +d.ink;
      commit(true);
      ui();
      change();
    } else if (d.s) {
      const [g, f] = d.s.split('.'),
        v = d.v === 'true' ? true : d.v === 'false' ? false : f === 'fine' ? +d.v : d.v;
      if (d.s === 's.land') {
        if (S.sheet.land !== v) {
          S.sheet.land = v;
          resize(S.sheet.h, S.sheet.w);
          sheetUI();
          size();
        }
      } else {
        o[f] = v;
        props();
      }
      commit(true);
      change();
    }
  });
  let lastFont = null;
  const newFont = (o) => o?.font || lastFont || 'gf:Sacramento';
  const dup = (id) => {
    const o = S.objs.find((q) => q.id === id);
    if (o) addObj({ ...JSON.parse(JSON.stringify(o)), id: undefined, ...{ id: uid() }, x: o.x + 6, y: o.y + 6 });
  };
  const del = (id) => {
    S.objs = S.objs.filter((q) => q.id !== id);
    if (sel === id) sel = null;
    commit(true);
    ui();
    change();
  };
  for (const id of ['fimg', 'fsvg', 'ffont', 'fwork'])
    $(id).onchange = (e) => {
      openFile(e.target.files[0]);
      e.target.value = '';
    };
  $('stage').ondragover = (e) => e.preventDefault();
  $('stage').ondrop = (e) => {
    e.preventDefault();
    openFile(e.dataTransfer.files[0]);
  };
  $('undo').onclick = () => jump(hist, fut);
  $('redo').onclick = () => jump(fut, hist);
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea,select')) return;
    const o = cur(),
      z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
    if (z === 'z') {
      e.preventDefault();
      e.shiftKey ? jump(fut, hist) : jump(hist, fut);
    } else if (z === 'd' && o) {
      e.preventDefault();
      dup(o.id);
    } else if (e.key === 'Escape') {
      if (mode === 'draw') endInk();
      else {
        sel = null;
        ui();
        draw();
      }
    } else if (o && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      del(o.id);
    } else if (o && e.target === cv && /^Arrow/.test(e.key)) {
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      o.x += { ArrowLeft: -s, ArrowRight: s }[e.key] || 0;
      o.y += { ArrowUp: -s, ArrowDown: s }[e.key] || 0;
      syncProps();
      commit();
      change();
    }
  });

  // ---------- simulation ----------
  const setSim = (v) => {
    sim = v;
    $('pos').value = Math.round(v * 1000);
    $('play').textContent = playing ? loc('Pause') : loc('Simulate');
    draw();
  };
  $('pos').oninput = (e) => {
    playing = false;
    setSim(e.target.value / 1000);
  };
  $('air').onchange = draw;
  $('play').onclick = () => {
    if (!P?.total) return;
    playing = !playing;
    if (playing && sim >= 1) sim = 0;
    let last = performance.now();
    const dur = clamp(P.time / 6, 4, 25) * 1000;
    const tick = (t) => {
      if (!playing) return;
      sim += Math.max(0, t - last) / dur;
      last = t;
      if (sim >= 1) {
        sim = 1;
        playing = false;
      }
      setSim(sim);
      if (playing) requestAnimationFrame(tick);
    };
    setSim(sim);
    if (playing) requestAnimationFrame(tick);
  };

  // ---------- G-code files ----------
  const slug = (s) =>
    (s || loc('drawing'))
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/œ/g, 'oe')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30) || loc('drawing');
  function plans() {
    const many = P.pens.length > 1,
      L = [
        {
          k: loc('prepare'),
          t: loc('Prepare'),
          on: 0,
          d: loc(
            'Homing, then the bed goes down. The printer always heats the nozzle to 140 °C to home: mind your fingers afterwards. Once per session is enough.',
          ),
          f: () => C.G.prepare(),
          prep: true,
          time: 90,
        },
        {
          k: loc('set-pen'),
          t: loc('Set the pen'),
          on: 1,
          d: loc(
            'Before you start it, fit the sheet and the holder, without the pen. Then slide the pen down to the paper and tighten the thumbscrew. The tip should land 10 mm from both edges of the front left corner. If not, move the sheet.',
          ),
          f: () => C.G.height(S.sheet, S.pen),
          time: 10,
        },
      ];
    for (const p of P.pens)
      L.push({
        k: loc('draw') + (many ? '-' + slug(INK[p.i][1]) : ''),
        t: many ? loc('Drawing, {0} pen', INK[p.i][1].toLowerCase()) : loc('Drawing'),
        on: 1,
        d:
          (many && p !== P.pens[0] ? loc('Before you start it, change the pen and run file 2 again.') + ' ' : '') +
          locn(
            p.strokes.length,
            'One lap around the frame without touching the sheet, then {0} stroke, about {1}.',
            'One lap around the frame without touching the sheet, then {0} strokes, about {1}.',
            mins(p.time),
          ),
        f: () => [...C.G.frame(S.sheet, S.pen, C.bounds(p.strokes)), ...C.G.draw(S.sheet, S.pen, p.strokes)],
        time: p.time + 20,
        art: p,
      });
    return P.pens.length ? L.map((x, i) => ({ ...x, n: i + 1, file: `${i + 1}-${x.k}_${slug(S.name)}.gcode` })) : [];
  }
  function steps() {
    if (!P) return;
    const L = plans();
    $('steps').innerHTML =
      L.map(
        (x) =>
          `<li><em class="${x.on ? 'on' : ''}">${x.on ? loc('Holder on') : loc('Holder off')}</em><b>${x.n}. ${x.t}</b><small>${esc(x.d)}</small></li>`,
      ).join('') || '<li><small>' + loc('Add a text, a drawing or a picture to generate the files.') + '</small></li>';
    $('zip').disabled = !L.length || P.wait;
    const w = $('which'),
      v = w.value;
    w.innerHTML = L.map((x) => `<option value="${x.n}">${x.n}. ${x.t}</option>`).join('');
    w.value = L.some((x) => x.n == v) ? v : L.length;
    if ($('det').open) show();
  }
  function thumb(x) {
    const c = document.createElement('canvas');
    c.width = c.height = 144;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 144, 144);
    g.lineCap = g.lineJoin = 'round';
    const s = S.sheet,
      k = 136 / Math.max(s.w, s.h),
      ox = (144 - s.w * k) / 2,
      oy = (144 - s.h * k) / 2;
    if (x.art) {
      g.strokeStyle = INK[x.art.i][0];
      g.lineWidth = Math.max(1, S.pen.tip * k);
      for (const p of x.art.strokes) {
        g.beginPath();
        p.forEach((q, i) => (i ? g.lineTo(ox + q[0] * k, oy + q[1] * k) : g.moveTo(ox + q[0] * k, oy + q[1] * k)));
        g.stroke();
      }
    } else {
      g.fillStyle = x.on ? '#ff6a2b' : '#2340d6';
      g.fillRect(0, 0, 144, 144);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.font = '800 84px sans-serif';
      g.fillText(x.n, 72, 94);
      g.font = '700 17px sans-serif';
      g.fillText(x.t, 72, 124, 136);
    }
    return c.toDataURL('image/png').split(',')[1];
  }
  function make(x) {
    const t = C.wrap(x.file.replace('.gcode', ''), x.f(), { time: x.time, thumb: thumb(x) });
    C.verify(t, x.prep);
    return t;
  }
  const show = () => {
    const x = plans().find((q) => q.n == $('which').value);
    if (!x) {
      $('code').textContent = '';
      return;
    }
    try {
      const l = make(x).split('\n'),
        i = l.findIndex((q) => q.includes('EXECUTABLE_BLOCK_START'));
      $('code').textContent =
        l.slice(i, i + 400).join('\n') +
        (l.length > i + 400 ? '\n; … ' + loc('{0} more lines', l.length - i - 400) : '');
    } catch (e) {
      $('code').textContent = loc('File refused: {0}', e.message);
    }
  };
  $('det').ontoggle = show;
  $('which').onchange = show;
  $('copy').onclick = async () => {
    const x = plans().find((q) => q.n == $('which').value);
    if (!x) return;
    try {
      await navigator.clipboard.writeText(make(x));
      note(loc('File copied.'));
    } catch (e) {
      note(loc('The browser refused the copy.'));
    }
  };
  const readme = (L) =>
    [
      'CENTAURINK',
      S.name,
      '',
      loc(
        'Sheet: {0} x {1} mm, {2} mm from the left edge and {3} mm from the front edge of the bed.',
        S.sheet.w,
        S.sheet.h,
        S.sheet.x,
        S.sheet.y,
      ),
      loc('Pen: {0} mm in diameter.', num2(S.pen.d)),
      '',
      loc('Every time you start a file: same side of the plate, levelling unticked.'),
      '',
      ...L.flatMap((x) => [
        `${x.n}. ${x.t} (${x.on ? loc('holder on') : loc('holder off')})${loc(': ')}${x.file}`,
        '   ' + x.d,
      ]),
      '',
      loc('For another drawing with the same pen: change the sheet and start its file 3 directly.'),
      loc('Always start again from file 1 after switching the printer on, printing a part or cancelling a file.'),
      loc('Take the holder off before any homing or print.'),
      loc('If you cancel a file, take the holder off and start again from file 1.'),
      '',
    ].join('\n');
  $('zip').onclick = async () => {
    compute();
    if (P.wait) return note(loc('The drawing is still being prepared. Try again in a moment.'));
    let data;
    try {
      const L = plans();
      data = C.zip([...L.map((x) => [x.file, make(x)]), [loc('README.txt'), readme(L)]]);
    } catch (e) {
      return note(loc('Files refused by the safety check: {0}', e.message), 0);
    }
    download('centaurink_' + slug(S.name) + '.zip', new Blob([data], { type: 'application/zip' }));
    note(loc('Files ready. Unzip them and copy the .gcode files to the USB stick.'));
  };

  // ---------- creations: save to a file, open a file ----------
  const WORK = 'traceur-cc2', // first name of the project, kept so that older files still open
    MACHINE = ['d', 'z', 'lift', 'vd', 'vt', 'acc', 'ox', 'oy'];
  const RANGE = {
    pen: {
      d: [7, 10.5],
      tip: [0.1, 2],
      z: [4, 15],
      lift: [3, 30],
      vd: [5, 200],
      vt: [20, 300],
      acc: [200, 5000],
      ox: [-10, 10],
      oy: [-10, 10],
    },
    sheet: { w: [20, 256], h: [20, 256], x: [0, 236], y: [0, 200], m: [0, 30] },
    obj: {
      x: [-400, 800],
      y: [-400, 800],
      rot: [-360, 360],
      w: [0.1, 800],
      h: [0.1, 800],
      size: [2, 150],
      line: [0.6, 2.5],
      track: [-0.2, 1],
      gap: [0.3, 5],
      angle: [-90, 90],
      thr: [0, 1],
      res: [120, 800],
      levels: [1, 4],
      min: [2, 40],
      detail: [0, 1],
      fine: [480, 960],
      short: [0.5, 10],
      shade: [0, 3],
    },
  };
  // A file can be damaged or edited by hand: keep only known fields, with values the app could have written itself
  const inRange = (o, R, base = {}) => {
    const r = { ...base };
    for (const k in R) if (Number.isFinite(o?.[k])) r[k] = clamp(o[k], ...R[k]);
    return r;
  };
  const pts = (p, n = 2) =>
      Array.isArray(p) ? p.filter((q) => Array.isArray(q) && q.length >= n && q.every(Number.isFinite)) : [],
    word = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const ASSET = {
    image: (a) =>
      /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(a.src) &&
      a.w > 0 &&
      a.h > 0 && { t: 'image', src: a.src, w: a.w, h: a.h },
    svg: (a) =>
      a.w > 0 &&
      a.h > 0 &&
      Array.isArray(a.items) && {
        t: 'svg',
        w: a.w,
        h: a.h,
        filled: !!a.filled,
        items: a.items.map((i) => ({
          f: !!i.f,
          e: !!i.e,
          s: (i.s || []).map((q) => ({ c: !!q.c, p: pts(q.p) })).filter((q) => q.p.length),
        })),
      },
    font: (a, id) => {
      const f = a.font,
        glyphs = {},
        kern = {};
      for (const c in f.glyphs) {
        const g = f.glyphs[c];
        if (Number.isFinite(g?.[0]) && /^[MLCQZ\d\s.,-]*$/.test(g[1])) glyphs[c] = [g[0], g[1]];
      }
      for (const k in f.kern) if (Number.isFinite(f.kern[k])) kern[k] = f.kern[k];
      return {
        t: 'font',
        font: {
          id,
          name: word(f.name, 40) || 'Police',
          cat: 'Imported',
          kind: 'outline',
          upm: f.upm > 0 ? f.upm : 1000,
          cap: f.cap > 0 ? f.cap : 700,
          glyphs,
          kern,
        },
      };
    },
  };
  const FIELDS = {
    mode: (v) => ['line', 'fill', 'both', 'center', 'sketch', 'tone', 'waves', 'contours', 'centerline'].includes(v),
    align: (v) => ['left', 'center', 'right'].includes(v),
    kind: (v) => Object.hasOwn(C.SHAPES, v),
    bold: (v) => v === !!v,
    ital: (v) => v === !!v,
    round: (v) => v === !!v,
    invert: (v) => v === !!v,
    cut: (v) => v === !!v,
    crop: (v) =>
      pts([v], 4).length &&
      v.length === 4 &&
      v.every((q) => q >= 0 && q <= 1) &&
      v[2] - v[0] > 0.005 &&
      v[3] - v[1] > 0.005,
  };
  function readWork(d) {
    if (d?.app !== WORK || !Array.isArray(d.S?.objs)) throw Error('foreign');
    if (d.v > 1) throw Error('newer');
    const b = sample(),
      assets = {},
      to = {},
      objs = [];
    for (const k in d.A || {}) {
      const a = d.A[k],
        same = A[k] && JSON.stringify(A[k]) === JSON.stringify(a),
        id = same || (!A[k] && /^\w{1,20}$/.test(k)) ? k : (a?.t || 'a')[0] + uid();
      let r = null;
      try {
        r = same ? A[k] : Object.hasOwn(ASSET, a?.t) && ASSET[a.t](a, id);
      } catch (e) {}
      if (r) {
        assets[id] = r;
        to[k] = id;
      }
    }
    const get = (k) => assets[to[k]],
      seen = new Set();
    for (const o of d.S.objs) {
      if (!o || !Object.hasOwn(NAMES, o.type)) continue;
      const id = /^\w{1,12}$/.test(o.id) && !seen.has(o.id) ? o.id : uid(),
        r = {
          id,
          type: o.type,
          ...inRange(o, RANGE.obj, {
            x: 105,
            y: 74,
            rot: 0,
            ...(o.type === 'text' ? { size: 15, line: 1.1, track: 0, align: 'center' } : { w: 60, h: 60 }),
            ...(o.type === 'image' ? IMG : { gap: 0.8, angle: 45 }),
            mode: { text: 'center', image: 'centerline' }[o.type] || 'line',
          }),
          pen: INK[o.pen] ? +o.pen : 1,
        };
      for (const k in FIELDS) if (k in o && FIELDS[k](o[k])) r[k] = o[k];
      if (typeof o.name === 'string') r.name = word(o.name, 80);
      if (o.type === 'text') {
        r.text = word(o.text, 4000);
        const f = word(o.font, 80);
        r.font = isTraced(f)
          ? f.slice(0, f.indexOf(':') + 1) + cleanName(f.slice(f.indexOf(':') + 1))
          : get(f)?.font
            ? to[f]
            : /^[\w-]+$/.test(f) && index.some((q) => q.id === f)
              ? f
              : 'gf:Sacramento';
      }
      if (o.type === 'shape' && !r.kind) continue;
      if (o.type === 'draw') {
        r.p = (Array.isArray(o.p) ? o.p : []).map((p) => pts(p)).filter((p) => p.length > 1);
        if (!r.p.length) continue;
      }
      if (o.type === 'svg' || o.type === 'image') {
        if (get(o.asset)?.t !== o.type) continue;
        r.asset = to[o.asset];
      }
      if (o.type === 'image' && Array.isArray(o.fix))
        r.fix = o.fix
          .filter(
            (s) =>
              Array.isArray(s?.p) &&
              s.p.length > 1 &&
              s.p.length % 2 === 0 &&
              s.p.every(Number.isFinite) &&
              s.r > 0 &&
              s.r < 1,
          )
          .map((s) => ({ k: s.k ? 1 : 0, r: s.r, p: s.p }));
      seen.add(id);
      objs.push(r);
    }
    const s = d.S.sheet || {};
    return {
      A: assets,
      lost: d.S.objs.length - objs.length,
      S: {
        name: word(d.S.name, 40),
        sheet: { ...inRange(s, RANGE.sheet, b.sheet), f: Object.hasOwn(FMT, s.f) ? s.f : 'X', land: s.land !== false },
        pen: upgrade(inRange(d.S.pen, RANGE.pen, b.pen), d.rev),
        objs,
      },
    };
  }
  async function openWork(f) {
    let w;
    try {
      w = readWork(JSON.parse(await f.text()));
    } catch (e) {
      return note(
        e.message === 'newer'
          ? loc('This creation comes from a newer version of Centaurink. Reload the page, then try again.')
          : loc('This file is not a Centaurink creation, or it is damaged.'),
        9000,
      );
    }
    if (mode === 'draw') endInk();
    playing = false;
    commit(true);
    // Settings already tuned for this printer win over those stored in the file
    const std = sample().pen,
      own = MACHINE.some((k) => S.pen[k] !== std[k]),
      kept = own && MACHINE.some((k) => S.pen[k] !== w.S.pen[k]);
    if (own) for (const k of MACHINE) w.S.pen[k] = S.pen[k];
    Object.assign(A, w.A);
    S = w.S;
    sel = null;
    tab = null;
    query = '';
    commit(true);
    all();
    size();
    setSim(1);
    change();
    note(
      [
        loc('Creation opened. “Undo” brings the previous one back.'),
        kept && loc('Your current pen and machine settings are kept.'),
        w.lost && locn(w.lost, '{0} unreadable item was skipped.', '{0} unreadable items were skipped.'),
      ]
        .filter(Boolean)
        .join(' '),
      9000,
    );
  }
  function saveWork() {
    if (mode === 'draw') endInk();
    commit(true);
    const used = {};
    for (const o of S.objs) for (const k of [o.asset, o.font]) if (k && Object.hasOwn(A, k)) used[k] = A[k];
    const filename = 'centaurink_' + slug(S.name) + '.json';
    download(
      filename,
      new Blob([JSON.stringify({ app: WORK, v: 1, rev: REV, S, A: used })], { type: 'application/json' }),
    );
    note(loc('Creation saved: {0}', filename));
  }
  $('save').onclick = saveWork;
  $('open').onclick = () => $('fwork').click();
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveWork();
    }
  });

  // ---------- start ----------
  async function start() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem(KEY));
    } catch (e) {}
    if (s?.S?.objs && s.S.sheet && s.S.pen) {
      const b = sample();
      S = { ...b, ...s.S, sheet: { ...b.sheet, ...s.S.sheet }, pen: upgrade({ ...b.pen, ...s.S.pen }, s.rev) };
      A = s.A || {};
      S.objs = S.objs.map((o) => (o.type === 'image' ? { ...IMG, ...o } : o));
    }
    shot = JSON.stringify(S);
    booted = true;
    if (!s) sel = 't';
    all();
    size();
    change();
    try {
      index = await (await fetch('fonts/index.json')).json();
      props();
    } catch (e) {
      note(loc('The font list could not be loaded. Reload the page.'));
    }
  }
  start();
  const ro = new ResizeObserver(size);
  ro.observe($('wrap'));
  document.fonts?.ready.then(draw);
}
