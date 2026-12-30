// 3D preview of the pen holder and STL downloads. The meshes are in model.json, in hundredths of a millimetre.
{
  const { loc } = I18N;
  const $ = (id) => document.getElementById(id),
    num = (n, d = 1) => n.toFixed(d).replace('.', I18N.comma);
  // Spirograph drawn on the A5 sheet, in bed millimetres
  const C = [128, 102.5],
    strokes = [],
    ring = (r, n = 90) =>
      Array.from({ length: n + 1 }, (_, i) => [
        C[0] + r * Math.cos((i / n) * 2 * Math.PI),
        C[1] + r * Math.sin((i / n) * 2 * Math.PI),
      ]);
  {
    const s = [];
    const a = 41,
      d = 21,
      k = 13 / 5;
    for (let i = 0; i <= 1800; i++) {
      const t = (i / 1800) * 2 * Math.PI * 5;
      s.push([C[0] + a * Math.cos(t) + d * Math.cos(k * t), C[1] + a * Math.sin(t) - d * Math.sin(k * t)]);
    }
    strokes.push(ring(66), s, ring(14));
  }
  $('ros').setAttribute(
    'd',
    strokes.map((s) => 'M' + s.map((p) => p[0].toFixed(1) + ' ' + (256 - p[1]).toFixed(1)).join('L')).join(''),
  );

  const axis = (d) => 44.64 + (d / 2) * Math.SQRT2;
  let model = null;
  const flip = (n) => n === 'clamp' || n === 'gauge';
  // Triangles in print position, with the lowest corner of the part at (x, y, 0)
  function laid(n, x = 0, y = 0) {
    const { p, i } = model[n],
      q = [],
      lo = [1e9, 1e9, 1e9],
      f = flip(n) ? -1 : 1;
    for (let k = 0; k < p.length; k += 3) {
      const v = [p[k] / 100, (f * p[k + 1]) / 100, (f * p[k + 2]) / 100];
      q.push(v);
      v.forEach((c, j) => (lo[j] = Math.min(lo[j], c)));
    }
    for (const v of q) {
      v[0] += x - lo[0];
      v[1] += y - lo[1];
      v[2] -= lo[2];
    }
    const t = [];
    for (let k = 0; k < i.length; k += 3) t.push([q[i[k]], q[i[k + 1]], q[i[k + 2]]]);
    return t;
  }
  function stl(ts) {
    const b = new DataView(new ArrayBuffer(84 + 50 * ts.length));
    b.setUint32(80, ts.length, true);
    ts.forEach(([A, B, D], f) => {
      const u = B.map((v, j) => v - A[j]),
        w = D.map((v, j) => v - A[j]);
      let N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...N) || 1;
      N = N.map((v) => v / l);
      [N, A, B, D].forEach((q, a) => q.forEach((v, j) => b.setFloat32(84 + 50 * f + 12 * a + 4 * j, v, true)));
    });
    return new Blob([b.buffer], { type: 'model/stl' });
  }
  const plate = () => [...laid('clamp'), ...laid('carriage', 78), ...laid('screw', 79, 32)];
  const files = {
    gauge: 'gauge.stl',
    clamp: 'clamp.stl',
    carriage: 'carriage.stl',
    screw: 'screw.stl',
    plate: 'plate.stl',
  };
  document.querySelectorAll('button.dl').forEach(
    (b) =>
      (b.onclick = () => {
        const n = b.dataset.f;
        if (!model) {
          $('say').textContent = loc('The model is still loading. Try again in a moment.');
          return;
        }
        const a = document.createElement('a'),
          url = URL.createObjectURL(stl(n === 'plate' ? plate() : laid(n)));
        a.href = url;
        a.download = files[n];
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1e4);
        $('say').textContent = loc('{0} is ready.', files[n]);
      }),
  );

  async function boot() {
    const v = $('v'),
      msg = $('msg');
    let ren;
    try {
      ren = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) {
      msg.textContent = loc('This browser cannot show the 3D view. You can still read the rest below.');
    }
    const res = await fetch('model.json');
    if (!res.ok) throw Error(res.status);
    const rd = res.body.getReader(),
      ch = [];
    let got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      ch.push(value);
      got += value.length;
      if (ren) msg.textContent = loc('Loading the 3D model: {0} KB', Math.round(got / 1024));
    }
    model = JSON.parse(await new Blob(ch).text());
    if (!ren) return;
    const T = THREE,
      sc = new T.Scene(),
      cam = new T.PerspectiveCamera(32, 1, 5, 3000);
    cam.up.set(0, 0, 1);
    ren.setPixelRatio(Math.min(devicePixelRatio, 2));
    ren.shadowMap.enabled = true;
    ren.shadowMap.type = T.PCFSoftShadowMap;
    ren.outputEncoding = T.sRGBEncoding;
    v.prepend(ren.domElement);
    const ctl = new T.OrbitControls(cam, ren.domElement);
    ctl.enableZoom = false;
    ctl.enablePan = false;
    ctl.maxPolarAngle = 1.95;
    ren.domElement.style.touchAction = 'pan-y';
    sc.add(new T.HemisphereLight(0xffffff, 0x8a94c8, 0.62));
    const sun = new T.DirectionalLight(0xffffff, 0.62);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.6;
    Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, far: 900 });
    sc.add(sun, sun.target);
    const col = (c) => new T.Color(c).convertSRGBToLinear(),
      mat = (c, o = {}) =>
        new T.MeshStandardMaterial({ color: col(c), roughness: 0.75, metalness: 0, flatShading: true, ...o });
    const geo = (n) => {
      const g = new T.BufferGeometry();
      g.setAttribute(
        'position',
        new T.BufferAttribute(
          Float32Array.from(model[n].p, (x) => x / 100),
          3,
        ),
      );
      g.setIndex(model[n].i);
      return g.toNonIndexed();
    };
    const mesh = (g, m, e) => {
      g.computeVertexNormals();
      const o = new T.Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      if (e) o.add(new T.LineSegments(new T.EdgesGeometry(g, 28), new T.LineBasicMaterial({ color: col(e) })));
      return o;
    };
    // Bed and sheet
    const bed = new T.Group(),
      box = (x, y, z, w, d, h, m) => {
        const o = mesh(new T.BoxGeometry(w, d, h), m);
        o.position.set(x, y, z);
        return o;
      };
    bed.add(box(128, 128, -3, 260, 268, 5, mat(0x3a3f55)));
    const sheet = box(128, 102.5, 0, 210, 148, 0.4, mat(0xffffff));
    bed.add(sheet);
    const ink = new T.Group();
    bed.add(ink);
    const lines = strokes.map((s) => {
      const l = new T.Line(
        new T.BufferGeometry().setFromPoints(s.map((p) => new T.Vector3(p[0], p[1], 0.45))),
        new T.LineBasicMaterial({ color: col(0x2340d6) }),
      );
      ink.add(l);
      return l;
    });
    sc.add(bed);
    // Toolhead
    const head = new T.Group(),
      hm = {
        cover: 0xd9deee,
        shell: 0xb9c1dc,
        rear: 0xb9c1dc,
        hotend: 0x8089a8,
        nozzle: 0xc99a4b,
        cutter: 0x9aa4c6,
        coupler: 0x9aa4c6,
      };
    for (const n in hm) head.add(mesh(geo(n), mat(hm[n], { side: T.DoubleSide }), n === 'cover' ? 0x8c96b8 : 0));
    for (const z of [38, 88]) {
      const r = mesh(
        new T.CylinderGeometry(4, 4, 190, 28).rotateZ(Math.PI / 2),
        mat(0xe9ecf7, { flatShading: false, roughness: 0.35 }),
      );
      r.position.set(3, 26, z);
      head.add(r);
    }
    const clamp = mesh(geo('clamp'), mat(0xff6a2b), 0x9c3306),
      car = new T.Group(),
      gauge = mesh(geo('gauge'), mat(0xf0f2fb), 0x6d779c);
    car.add(mesh(geo('carriage'), mat(0xffd23f), 0x8a6a00));
    const green = () => mesh(geo('screw'), mat(0x2fc48d), 0x0a5a3d),
      screw = new T.Group(),
      spin = new T.Group(),
      sm = green(),
      loose = green();
    sm.position.z = -6;
    spin.add(sm);
    spin.rotation.order = 'ZYX';
    screw.rotation.x = -Math.PI / 2;
    screw.add(spin);
    car.add(screw);
    loose.position.set(146, 75, 0);
    sc.add(loose);
    let pen = null,
      D = 9;
    const setPen = (d) => {
      D = d;
      if (pen) car.remove(pen);
      pen = new T.Group();
      const b = mesh(
        new T.CylinderGeometry(d / 2, d / 2, 122, 40).rotateX(Math.PI / 2),
        mat(0x10142b, { flatShading: false, roughness: 0.45 }),
      );
      b.position.z = 72;
      const k = mesh(
        new T.CylinderGeometry(d / 2, 1.2, 13, 40).rotateX(Math.PI / 2),
        mat(0xf2f4fd, { flatShading: false }),
      );
      k.position.z = 4.5;
      const t = mesh(new T.CylinderGeometry(0.5, 0.35, 5, 16).rotateX(Math.PI / 2), mat(0x2340d6));
      t.position.z = -4.5;
      const cap = mesh(
        new T.CylinderGeometry(d / 2 + 0.15, d / 2 + 0.15, 9, 40).rotateX(Math.PI / 2),
        mat(0x2340d6, { flatShading: false }),
      );
      cap.position.z = 128;
      pen.add(b, k, t, cap);
      pen.position.y = -axis(d);
      car.add(pen);
      $('ax').textContent = loc('{0} mm, axis at {1} mm', num(d), num(axis(d), 0));
    };
    sc.add(head, clamp, car, gauge);
    // State: pen progress along the strokes
    const path = [];
    strokes.forEach((s, k) => {
      path.push({ p: s[0], up: 1, k, n: 0 });
      s.forEach((p, n) => path.push({ p, up: 0, k, n: n + 1 }));
      path.push({ p: s[s.length - 1], up: 1, k, n: s.length });
    });
    let L = [0];
    for (let i = 1; i < path.length; i++)
      L.push(
        L[i - 1] +
          Math.hypot(path[i].p[0] - path[i - 1].p[0], path[i].p[1] - path[i - 1].p[1]) +
          (path[i].up !== path[i - 1].up ? 25 : 0),
      );
    const total = L[L.length - 1];
    let s = total * 0.6,
      play = false,
      fresh = true,
      mode = 'mount',
      mix = 1,
      from = null,
      out = 0,
      out0 = 0,
      view = null,
      vt = 1,
      V0,
      V1;
    const at = (s) => {
      let i = 1;
      while (i < L.length - 1 && L[i] < s) i++;
      const f = Math.min(1, (s - L[i - 1]) / (L[i] - L[i - 1] || 1)),
        a = path[i - 1],
        b = path[i];
      return {
        x: a.p[0] + (b.p[0] - a.p[0]) * f,
        y: a.p[1] + (b.p[1] - a.p[1]) * f,
        up: a.up + (b.up - a.up) * f,
        k: a.k,
        n: a.k === b.k ? a.n : 0,
        b,
      };
    };
    const qf = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI),
      q0 = new T.Quaternion();
    function pose() {
      const a = at(s),
        nx = a.x,
        ny = a.y + axis(D),
        lift = a.up,
        nz = 5 + 15 * lift,
        slide = Math.max(0, 2 - 15 * lift);
      const N = new T.Vector3(nx, ny, 0);
      const o = { bed: -nz, N, c: [N.clone(), q0], k: [N.clone().add(new T.Vector3(0, 0, slide)), q0], a };
      if (mode === 'explode') {
        o.c = [N.clone().add(new T.Vector3(0, -52, 22)), q0];
        o.k = [N.clone().add(new T.Vector3(0, -112, 34)), q0];
      }
      if (mode === 'print') {
        o.bed = 0;
        o.c = [new T.Vector3(62, 110, 110), qf];
        o.k = [new T.Vector3(150, 165, -24), q0];
      }
      return o;
    }
    function apply(dt) {
      const o = pose();
      mix = Math.min(1, mix + dt * 1.8);
      const e = mix * mix * (3 - 2 * mix);
      for (const [m, t] of [
        [clamp, o.c],
        [car, o.k],
      ]) {
        if (mix < 1 && from) {
          const f = from.get(m);
          m.position.lerpVectors(f.p, t[0], e);
          m.quaternion.copy(f.q).slerp(t[1], e);
        } else {
          m.position.copy(t[0]);
          m.quaternion.copy(t[1]);
        }
      }
      // The thumbscrew turns as it leaves its thread
      out = out0 + ((mode === 'explode' ? 1 : 0) - out0) * e;
      {
        const y = -axis(D) - D / 2 - 13;
        screw.position.set(0, y - 34 * out, 47);
        spin.rotation.z = 2 * Math.PI * ((y + 51.01 + 4.5 + 13) / 3 - 1.6 * out);
      }
      head.position.copy(o.N);
      bed.position.z = o.bed;
      const pr = mode === 'print';
      head.visible = !pr && $('hd').checked;
      sheet.visible = ink.visible = !pr;
      gauge.visible = pr;
      gauge.position.set(195, 58, 110);
      gauge.quaternion.copy(qf);
      pen.visible = screw.visible = !pr;
      loose.visible = pr;
      lines.forEach((l, k) => l.geometry.setDrawRange(0, k < o.a.k ? 1e9 : k === o.a.k ? o.a.n : 0));
      return o;
    }
    const views = {
      mount: () => {
        const n = pose().N;
        return [
          [n.x + 2, n.y - 30, 54],
          [-205, -330, 120],
        ];
      },
      explode: () => {
        const n = pose().N;
        return [
          [n.x, n.y - 62, 60],
          [-330, -235, 120],
        ];
      },
      print: () => [
        [128, 100, 30],
        [-120, -300, 215],
      ],
      draw: () => [
        [128, 118, 38],
        [-230, -430, 270],
      ],
    };
    const fit = () => Math.max(1, 1.28 / cam.aspect);
    function go(n) {
      const [t, o] = views[n](),
        z = fit();
      view = n;
      V0 = [ctl.target.clone(), cam.position.clone()];
      V1 = [new T.Vector3(...t), new T.Vector3(...t).add(new T.Vector3(...o).multiplyScalar(z))];
      vt = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 0;
      if (vt) jump();
      kick();
    }
    function jump() {
      ctl.target.copy(V1[0]);
      cam.position.copy(V1[1]);
    }
    // Labels, placed in the drawing
    const NS = 'http://www.w3.org/2000/svg',
      lab = $('lab'),
      svg = document.createElementNS(NS, 'svg');
    lab.append(svg);
    const mk = (t, obj, p, side, dy) => {
      const e = document.createElement('span');
      e.textContent = t;
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('stroke', '#10142b');
      l.setAttribute('stroke-width', '1.5');
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('r', '3.5');
      c.setAttribute('fill', '#10142b');
      svg.append(l, c);
      lab.append(e);
      return { e, l, c, obj, p: new T.Vector3(...p), side, dy };
    };
    const sets = {
      mount: [
        mk(loc('Clamp'), clamp, [37, -20, 96], 1, -34),
        mk(loc('Carriage'), car, [-13, -52, 50], -1, -6),
        mk(loc('Pen'), car, [-4, -51, 118], -1, -10),
        mk(loc('Thumbscrew'), spin, [8, -8, -3], 1, 26),
        mk(loc('Original cover'), head, [-27, -24, 40], -1, 44),
      ],
      print: [
        mk(loc('Clamp, upside down'), clamp, [3, -41, 60], -1, -60),
        mk(loc('Carriage'), car, [0, -52, 70], 1, -46),
        mk(loc('Thumbscrew'), loose, [-6, -6, 3], -1, 44),
        mk(loc('Test gauge'), gauge, [34, -20, 96], 1, 40),
      ],
    };
    sets.explode = sets.mount;
    function labels() {
      const W = v.clientWidth,
        H = v.clientHeight,
        small = W < 620,
        on = play ? [] : sets[mode];
      for (const q of new Set([...sets.mount, ...sets.print])) {
        const show = on.includes(q) && q.obj.visible;
        q.e.style.display = q.l.style.display = q.c.style.display = show ? '' : 'none';
        if (!show) continue;
        const p = q.obj.localToWorld(q.p.clone()).project(cam),
          x = ((p.x + 1) / 2) * W,
          y = ((1 - p.y) / 2) * H,
          gap = small ? 26 : 58,
          w = q.e.offsetWidth,
          h = q.e.offsetHeight;
        let lx = q.side > 0 ? x + gap : x - gap - w,
          ly = y + q.dy * (small ? 0.7 : 1) - h / 2;
        lx = Math.max(8, Math.min(W - w - 8, lx));
        ly = Math.max(6, Math.min(H - h - 6, ly));
        q.e.style.transform = `translate(${lx}px,${ly}px)`;
        q.l.setAttribute('x1', x);
        q.l.setAttribute('y1', y);
        q.l.setAttribute('x2', lx + (lx > x ? 0 : lx + w < x ? w : w / 2));
        q.l.setAttribute('y2', ly + h / 2);
        q.c.setAttribute('cx', x);
        q.c.setAttribute('cy', y);
      }
    }
    let raf = 0,
      last = 0;
    const kick = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    function frame(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (play) {
        s = Math.min(total, s + dt * 400);
        if (s >= total) {
          play = false;
          $('go').textContent = loc('Draw it again');
        }
      }
      if (vt < 1) {
        vt = Math.min(1, vt + dt * 1.4);
        const e = vt * vt * (3 - 2 * vt);
        ctl.target.lerpVectors(V0[0], V1[0], e);
        cam.position.lerpVectors(V0[1], V1[1], e);
      }
      apply(dt);
      ctl.update();
      sun.target.position.copy(ctl.target);
      sun.position.copy(ctl.target).add(new T.Vector3(-150, -190, 330));
      sun.target.updateMatrixWorld();
      ren.render(sc, cam);
      labels();
      if (play || mix < 1 || vt < 1) kick();
    }
    function size() {
      const W = v.clientWidth,
        H = v.clientHeight;
      ren.setSize(W, H);
      cam.aspect = W / H;
      cam.updateProjectionMatrix();
      if (view && vt >= 1) {
        const [t, o] = views[view]();
        V1 = [new T.Vector3(...t), new T.Vector3(...t).add(new T.Vector3(...o).multiplyScalar(fit()))];
        jump();
      }
      kick();
    }
    const setMode = (m) => {
      out0 = out;
      from = new Map([clamp, car].map((o) => [o, { p: o.position.clone(), q: o.quaternion.clone() }]));
      mode = m;
      mix = 0;
      document.querySelectorAll('#seg button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m));
    };
    $('seg').onclick = (e) => {
      const m = e.target.dataset?.m;
      if (!m) return;
      play = false;
      fresh = true;
      $('go').textContent = loc('Start a drawing');
      setMode(m);
      go(m);
    };
    $('go').onclick = () => {
      if (play) {
        play = false;
        $('go').textContent = loc('Resume');
        kick();
        return;
      }
      if (mode !== 'mount') setMode('mount');
      if (s >= total || fresh) s = 0;
      fresh = false;
      play = true;
      $('go').textContent = loc('Pause');
      go('draw');
    };
    $('hd').onchange = kick;
    $('di').oninput = (e) => {
      setPen(+e.target.value);
      kick();
    };
    ctl.addEventListener('change', kick);
    ctl.addEventListener('start', () => {
      vt = 1;
    });
    setPen(9);
    apply(1);
    msg.remove();
    cam.aspect = v.clientWidth / v.clientHeight;
    {
      const [t, o] = views.mount();
      view = 'mount';
      V1 = [new T.Vector3(...t), new T.Vector3(...t).add(new T.Vector3(...o).multiplyScalar(fit()))];
      jump();
    }
    const ro = new ResizeObserver(size);
    ro.observe(v);
  }
  boot().catch(() => {
    const m = $('msg');
    if (m) m.textContent = loc('The 3D model could not be loaded. Reload the page to try again.');
  });
}
