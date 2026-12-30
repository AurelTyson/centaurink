// Two small networks that run in the browser on the graphics chip (TensorFlow.js, WebGL).
// U²-Net-P (Apache-2.0) finds the subject of a photo, TEED (MIT) draws its lines.
globalThis.ML = (() => {
  const BYTES = { tf: 1469843, subject: 3061998, lines: 317688 },
    got = {},
    nets = {};
  let tf,
    boot,
    chain = Promise.resolve();
  const api = { onprogress() {}, subject: (c) => queue(() => subject(c)), lines: (c) => queue(() => lines(c)) };
  const queue = (f) => {
    const r = chain.then(f);
    chain = r.catch(() => {});
    return r;
  };
  const tell = (k, n) => {
    got[k] = n;
    const ks = Object.keys(got),
      all = ks.reduce((a, q) => a + BYTES[q], 0);
    api.onprogress(Math.min(1, ks.reduce((a, q) => a + Math.min(got[q], BYTES[q]), 0) / all));
  };
  async function get(url, k) {
    tell(k, 0);
    const r = await fetch(url);
    if (!r.ok) throw Error('network');
    if (!r.body) {
      const t = await r.text();
      tell(k, BYTES[k]);
      return t;
    }
    const rd = r.body.getReader(),
      dec = new TextDecoder();
    let t = '',
      n = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      t += dec.decode(value, { stream: true });
      tell(k, n);
    }
    tell(k, BYTES[k]);
    return t + dec.decode();
  }
  const engine = () =>
    (boot ||= (async () => {
      tell('tf', 0);
      if (!globalThis.tf)
        await new Promise((ok, no) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
          s.onload = ok;
          s.onerror = () => no(Error('network'));
          document.head.append(s);
        });
      tell('tf', BYTES.tf);
      tf = globalThis.tf;
      let on = false;
      try {
        on = await tf.setBackend('webgl');
      } catch (e) {}
      if (!on) throw Error('webgl');
      await tf.ready();
    })().catch((e) => {
      boot = null;
      throw e;
    }));
  const bytes = (s) => {
    const b = atob(s),
      u = new Uint8Array(b.length);
    for (let i = 0; i < u.length; i++) u[i] = b.charCodeAt(i);
    return u.buffer;
  };
  const net = (k) =>
    (nets[k] ||= (async () => {
      const [txt] = await Promise.all([get('models/' + k + '.json', k), engine()]),
        d = JSON.parse(txt),
        last = {};
      d.T = d.w.map((w) => {
        if (w.f) return tf.tensor(new Float32Array(bytes(w.f)), w.s);
        const q = new Uint16Array(bytes(w.q)),
          lo = new Float32Array(bytes(w.lo)),
          sc = new Float32Array(bytes(w.sc)),
          v = new Float32Array(q.length),
          n = w.s[w.a],
          z = w.a === 3 ? 1 : w.s[3];
        for (let i = 0; i < v.length; i++) {
          const c = ((i / z) | 0) % n;
          v[i] = q[i] * sc[c] + lo[c];
        }
        return tf.tensor(v, w.s);
      });
      d.ops.forEach((e, n) => e.i.forEach((i) => (last[i] = n)));
      d.last = last;
      return d;
    })().catch((e) => {
      delete nets[k];
      throw e;
    }));
  // Plain interpreter: each op reads earlier results, which are freed after their last use
  function run(d, x) {
    const v = [x],
      T = d.T;
    d.ops.forEach((e, n) => {
      const i = e.i.map((k) => v[k]),
        a = i[0];
      v[n + 1] = tf.tidy(() => {
        switch (e.t) {
          case 'Conv':
            return (
              e.dw
                ? tf.depthwiseConv2d(a, T[e.w], e.st, e.p, 'NHWC', e.d, 'floor')
                : tf.conv2d(a, T[e.w], e.st, e.p, 'NHWC', e.d, 'floor')
            ).add(T[e.b]);
          case 'ConvTranspose': {
            const [h, w, c] = T[e.w].shape,
              f = (s, k) => (s - 1) * e.st + k - 2 * e.p;
            return tf
              .conv2dTranspose(a, T[e.w], [1, f(a.shape[1], h), f(a.shape[2], w), c], e.st, e.p, 'floor')
              .add(T[e.b]);
          }
          case 'MaxPool':
            return tf.maxPool(a, e.k, e.st, e.p, 'floor');
          case 'Resize':
            return tf.image.resizeBilinear(a, e.z, false, true);
          case 'Concat':
            return tf.concat(i, 3);
          case 'ReduceSum':
            return a.sum(3, true);
          case 'Relu':
            return a.relu();
          case 'Sigmoid':
            return a.sigmoid();
          case 'Log':
            return a.log();
          case 'Tanh':
            return a.tanh();
          case 'Add':
            return a.add('c' in e ? e.c : i[1]);
          case 'Mul':
            return a.mul('c' in e ? e.c : i[1]);
        }
        throw Error(e.t);
      });
      for (const k of new Set(e.i)) if (d.last[k] === n) v[k].dispose();
    });
    return v[d.out];
  }
  const read = async (t) => {
    const d = await t.data();
    t.dispose();
    let lo = Infinity,
      hi = -Infinity;
    for (const x of d) {
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
    if (!(hi > lo)) throw Error('empty');
    return { d, lo, hi };
  };
  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  // Line strength 0..255 for a canvas whose sides are multiples of 8
  async function lines(c) {
    const d = await net('lines'),
      { d: e } = await read(
        run(
          d,
          tf.tidy(() => tf.browser.fromPixels(c).toFloat().reverse(2).sub([104.007, 116.669, 122.679]).expandDims(0)),
        ),
      ),
      out = new Uint8Array(e.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, e[i] * 255));
    return out;
  }
  const N = 320;
  async function find(img, x, y, w, h) {
    const d = await net('subject'),
      c = canvas(N, N),
      g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, x, y, w, h, 0, 0, N, N);
    const {
      d: v,
      lo,
      hi,
    } = await read(
      run(
        d,
        tf.tidy(() => {
          const t = tf.browser.fromPixels(c).toFloat();
          return t.div(t.max()).sub([0.485, 0.456, 0.406]).div([0.229, 0.224, 0.225]).expandDims(0);
        }),
      ),
    );
    return Uint8ClampedArray.from(v, (q) => ((q - lo) / (hi - lo)) * 255);
  }
  // Drop the crumbs: patches far smaller than the main one
  function tidy(m) {
    const id = new Int32Array(N * N),
      size = [0],
      st = [];
    for (let i = 0; i < m.length; i++)
      if (m[i] > 100 && !id[i]) {
        let n = 0;
        const k = size.length;
        id[i] = k;
        st.push(i);
        while (st.length) {
          const j = st.pop(),
            x = j % N;
          n++;
          for (const q of [x ? j - 1 : -1, x < N - 1 ? j + 1 : -1, j - N, j + N])
            if (q >= 0 && q < m.length && m[q] > 100 && !id[q]) {
              id[q] = k;
              st.push(q);
            }
        }
        size.push(n);
      }
    const top = Math.max(...size);
    for (let i = 0; i < m.length; i++) if (id[i] ? size[id[i]] < top * 0.06 : m[i] < 40) m[i] = 0;
    return m;
  }
  const box = (m) => {
    let a = N,
      b = N,
      c = -1,
      d = -1;
    for (let i = 0; i < m.length; i++)
      if (m[i] > 127) {
        const x = i % N,
          y = (i / N) | 0;
        if (x < a) a = x;
        if (x > c) c = x;
        if (y < b) b = y;
        if (y > d) d = y;
      }
    return c < 0 ? null : [a / N, b / N, (c + 1) / N, (d + 1) / N];
  };
  const paint = (m) => {
    const c = canvas(N, N),
      g = c.getContext('2d'),
      p = g.createImageData(N, N);
    for (let i = 0; i < m.length; i++) p.data[4 * i + 3] = m[i];
    g.putImageData(p, 0, 0);
    return c;
  };
  // Subject as a canvas whose opacity is the mask. A small subject gets a second, closer look
  async function subject(img) {
    const W = img.naturalWidth,
      H = img.naturalHeight,
      k = 640 / Math.max(W, H),
      out = canvas(Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k))),
      g = out.getContext('2d', { willReadFrequently: true }),
      m = tidy(await find(img, 0, 0, W, H)),
      b = box(m);
    g.imageSmoothingQuality = 'high';
    g.drawImage(paint(m), 0, 0, out.width, out.height);
    if (b && (b[2] - b[0]) * (b[3] - b[1]) < 0.55) {
      const u = (b[2] - b[0]) * 0.12,
        v = (b[3] - b[1]) * 0.12,
        r = [Math.max(0, b[0] - u), Math.max(0, b[1] - v), Math.min(1, b[2] + u), Math.min(1, b[3] + v)],
        n = tidy(await find(img, r[0] * W, r[1] * H, (r[2] - r[0]) * W, (r[3] - r[1]) * H));
      let both = 0,
        any = 0;
      for (let i = 0; i < n.length; i++) {
        const x = r[0] + (((i % N) + 0.5) / N) * (r[2] - r[0]),
          y = r[1] + ((((i / N) | 0) + 0.5) / N) * (r[3] - r[1]),
          p = m[((y * N) | 0) * N + ((x * N) | 0)] > 127,
          q = n[i] > 127;
        both += p && q;
        any += p || q;
      }
      if (both / any > 0.75) {
        g.clearRect(0, 0, out.width, out.height);
        g.drawImage(
          paint(n),
          r[0] * out.width,
          r[1] * out.height,
          (r[2] - r[0]) * out.width,
          (r[3] - r[1]) * out.height,
        );
      }
    }
    return out;
  }
  return api;
})();
