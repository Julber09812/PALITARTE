'use strict';
/*
 * Prototipo: imagen -> mosaico de palitos (con profundidad opcional).
 * Todo corre en el navegador; la imagen nunca se envía a ningún servidor.
 */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  // Medidas en mm. "util" = largo recto aprovechable (sin las puntas redondeadas).
  const STICKS = {
    chupete: { largo: 114, util: 100, ancho: 10, grosor: 2 },
    bajalenguas: { largo: 150, util: 136, ancho: 18, grosor: 1.6 },
  };
  const KERF = 1; // mm que se pierden en cada corte (aprox.)
  const MAX_EXTRA = 3; // capas extra máximas por color

  const NAMED = [
    ['Rojo', [220, 40, 40]], ['Naranja', [245, 140, 30]], ['Amarillo', [250, 215, 40]],
    ['Verde', [60, 170, 70]], ['Verde oscuro', [30, 100, 50]], ['Celeste', [100, 190, 240]],
    ['Azul', [40, 80, 200]], ['Morado', [130, 60, 170]], ['Rosado', [245, 150, 190]],
    ['Marrón', [130, 80, 40]], ['Negro', [25, 25, 25]], ['Gris', [130, 130, 130]],
    ['Blanco', [245, 245, 245]], ['Beige', [225, 200, 160]], ['Terracota', [190, 95, 70]],
    ['Salmón', [240, 130, 115]], ['Vino', [120, 25, 40]], ['Lila', [190, 160, 220]],
    ['Turquesa', [40, 180, 170]], ['Crema', [250, 240, 200]], ['Gris claro', [200, 200, 200]],
    ['Gris oscuro', [70, 70, 70]], ['Verde claro', [150, 210, 90]], ['Mostaza', [205, 165, 40]],
    ['Piel', [240, 195, 160]],
  ];
  // De claro a oscuro.
  const WOOD = [[233, 207, 160], [205, 165, 110], [165, 115, 70], [110, 70, 40], [55, 35, 22]];
  const WOOD_NAMES = ['Natural', 'Teñido claro', 'Teñido medio', 'Teñido oscuro', 'Quemado'];
  // Caja de témperas escolar típica (12 colores + piel). Colores aproximados.
  const TEMPERAS = [
    ['Blanco', [255, 255, 255]], ['Negro', [26, 26, 26]], ['Amarillo', [255, 212, 0]],
    ['Naranja', [255, 122, 0]], ['Rojo', [227, 0, 15]], ['Rosado', [240, 110, 170]],
    ['Morado', [106, 44, 145]], ['Azul', [0, 71, 171]], ['Celeste', [63, 169, 245]],
    ['Verde', [0, 149, 59]], ['Verde claro', [140, 198, 63]], ['Marrón', [123, 74, 18]],
    ['Piel', [247, 200, 160]],
  ];

  const S = {
    src: null,      // imagen que se convierte (ya recortada)
    orig: null,     // imagen original, sin recortar
    crop: null,     // recorte {x, y, w, h} en proporción 0..1, o null
    srcId: 0,       // cambia con cada imagen o recorte nuevo
    stick: 'chupete',
    ...STICKS.chupete,
    detail: 4,
    cols: 30,
    colors: 6,
    colorMode: 'pintado', // pintado | caja | madera
    caja: new Set(TEMPERAS.map((_, i) => i)), // témperas que la persona tiene
    edits: new Map(), // correcciones a mano: celda → color (-1 = vacía)
    editsKey: '',
    undo: [],
    editMode: false,
    brush: 0,
    planZoom: 1,
    pieza: 'enteros', // enteros | tiras | cuadros
    orient: 'h', // h | v
    quitarFondo: true,
    tol: 60,
    profundidad: true,
    heights: [],
    heightsSig: '',
    planLayer: 0,
    planView: 'plano', // plano | 3d (recuadro bajo los ajustes)
  };
  let R = null; // último resultado calculado

  // ---------------------------------------------------------------- utilidades
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const fmt = (n) => n.toLocaleString('es');
  const cm = (mm) => (mm / 10).toLocaleString('es', { maximumFractionDigits: 1 });
  const mmFmt = (mm) => mm.toLocaleString('es', { maximumFractionDigits: 1 });

  function rng(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function detailToParams(d) {
    const t = (d - 1) / 9;
    return { cols: Math.round(12 + t * 68), colors: Math.round(2 + t * 10) };
  }

  // sRGB -> CIE Lab (D65), para comparar colores como los ve una persona.
  function rgb2lab(rgb) {
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [r, g, b] = rgb.map(lin);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
  }
  const NAMED_LAB = NAMED.map(([name, c]) => [name, rgb2lab(c)]);

  function nearestName(rgb) {
    const L = rgb2lab(rgb);
    let best = NAMED_LAB[0][0], bd = Infinity;
    for (const [name, c] of NAMED_LAB) {
      const d = (L[0] - c[0]) ** 2 + (L[1] - c[1]) ** 2 + (L[2] - c[2]) ** 2;
      if (d < bd) { bd = d; best = name; }
    }
    return best;
  }

  // ------------------------------------------------------------ procesamiento
  // Reduce la imagen por pasos para promediar bien los colores.
  function downscale(src, w, h) {
    let cur = src, cw = src.width, ch = src.height;
    while (cw / 2 >= w * 2 && ch / 2 >= h * 2) {
      cw = Math.floor(cw / 2); ch = Math.floor(ch / 2);
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(cur, 0, 0, cw, ch);
      cur = c;
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }

  // Marca como vacías las celdas transparentes y, opcionalmente, el fondo
  // uniforme conectado al borde (relleno por inundación).
  function backgroundMask(px, cols, rows, useColor, tol) {
    const n = cols * rows;
    const empty = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (px[i * 4 + 3] < 128) empty[i] = 1;
    if (!useColor) return empty;

    const border = [];
    for (let c = 0; c < cols; c++) { border.push(c); if (rows > 1) border.push((rows - 1) * cols + c); }
    for (let r = 1; r < rows - 1; r++) { border.push(r * cols); if (cols > 1) border.push(r * cols + cols - 1); }

    const buckets = new Map();
    let opaque = 0;
    for (const i of border) {
      if (empty[i]) continue;
      opaque++;
      const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += g; e.b += b;
      buckets.set(key, e);
    }
    let best = null;
    for (const e of buckets.values()) if (!best || e.n > best.n) best = e;
    // Si el borde no tiene un color dominante, probablemente no hay fondo liso.
    if (!best || best.n < opaque * 0.3) return empty;
    const bg = [best.r / best.n, best.g / best.n, best.b / best.n];

    const tol2 = tol * tol;
    const similar = (i) => {
      if (px[i * 4 + 3] < 128) return true;
      const dr = px[i * 4] - bg[0], dg = px[i * 4 + 1] - bg[1], db = px[i * 4 + 2] - bg[2];
      return dr * dr + dg * dg + db * db <= tol2;
    };
    const seen = new Uint8Array(n);
    const queue = [];
    for (const i of border) if (!seen[i] && similar(i)) { seen[i] = 1; queue.push(i); }
    while (queue.length) {
      const i = queue.pop();
      empty[i] = 1;
      const r = (i / cols) | 0, c = i % cols;
      if (c > 0 && !seen[i - 1] && similar(i - 1)) { seen[i - 1] = 1; queue.push(i - 1); }
      if (c < cols - 1 && !seen[i + 1] && similar(i + 1)) { seen[i + 1] = 1; queue.push(i + 1); }
      if (r > 0 && !seen[i - cols] && similar(i - cols)) { seen[i - cols] = 1; queue.push(i - cols); }
      if (r < rows - 1 && !seen[i + cols] && similar(i + cols)) { seen[i + cols] = 1; queue.push(i + cols); }
    }
    return empty;
  }

  // k-means con inicio k-means++ determinista. pts es un arreglo plano de dim valores por punto.
  function kmeans(pts, dim, k, iters) {
    const N = pts.length / dim;
    k = Math.min(k, N);
    const w = dim === 3 ? [2, 4, 3] : [1]; // pesos perceptuales aproximados para RGB
    const rand = rng(12345);
    const C = new Float64Array(k * dim);
    const d2 = (p, c) => {
      let s = 0;
      for (let j = 0; j < dim; j++) { const t = pts[p * dim + j] - C[c * dim + j]; s += w[j] * t * t; }
      return s;
    };
    const setC = (c, p) => { for (let j = 0; j < dim; j++) C[c * dim + j] = pts[p * dim + j]; };

    setC(0, Math.floor(rand() * N));
    const D = new Float64Array(N);
    let found = 1;
    for (let c = 1; c < k; c++) {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        let m = Infinity;
        for (let cc = 0; cc < c; cc++) m = Math.min(m, d2(i, cc));
        D[i] = m; sum += m;
      }
      if (sum === 0) break; // no hay más colores distintos
      let r = rand() * sum, pick = N - 1;
      for (let i = 0; i < N; i++) { r -= D[i]; if (r <= 0) { pick = i; break; } }
      setC(c, pick);
      found++;
    }
    k = found;

    const A = new Int32Array(N);
    const sums = new Float64Array(k * dim);
    const counts = new Int32Array(k);
    for (let it = 0; it < iters; it++) {
      let changed = 0;
      for (let i = 0; i < N; i++) {
        let best = 0, bd = Infinity;
        for (let c = 0; c < k; c++) { const d = d2(i, c); if (d < bd) { bd = d; best = c; } }
        if (A[i] !== best) { changed++; A[i] = best; }
      }
      if (it > 0 && changed === 0) break;
      sums.fill(0); counts.fill(0);
      for (let i = 0; i < N; i++) {
        counts[A[i]]++;
        for (let j = 0; j < dim; j++) sums[A[i] * dim + j] += pts[i * dim + j];
      }
      for (let c = 0; c < k; c++) if (counts[c]) for (let j = 0; j < dim; j++) C[c * dim + j] = sums[c * dim + j] / counts[c];
    }
    return { C, A, k };
  }

  // Agrupa los píxeles finos en k colores. Entrena con una muestra y asigna todos.
  function cluster(px, empty, n, madera, k) {
    const assign = new Int16Array(n).fill(-1);
    const idx = [];
    for (let i = 0; i < n; i++) if (!empty[i]) idx.push(i);
    if (!idx.length) return { assign, centers: [], dim: 1 };

    const dim = madera ? 1 : 3;
    const w = dim === 3 ? [2, 4, 3] : [1];
    const feat = (i, out) => {
      if (madera) out[0] = lum([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
      else { out[0] = px[i * 4]; out[1] = px[i * 4 + 1]; out[2] = px[i * 4 + 2]; }
    };
    const step = Math.max(1, Math.floor(idx.length / 20000));
    const m = Math.ceil(idx.length / step);
    const pts = new Float64Array(m * dim);
    const tmp = [0, 0, 0];
    for (let p = 0; p < m; p++) {
      feat(idx[p * step], tmp);
      for (let j = 0; j < dim; j++) pts[p * dim + j] = tmp[j];
    }
    const km = kmeans(pts, dim, k, 25);
    const centers = [];
    for (let c = 0; c < km.k; c++) centers.push(Array.from(km.C.slice(c * dim, c * dim + dim)));

    for (const i of idx) {
      feat(i, tmp);
      let best = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        let d = 0;
        for (let j = 0; j < dim; j++) { const t = tmp[j] - centers[c][j]; d += w[j] * t * t; }
        if (d < bd) { bd = d; best = c; }
      }
      assign[i] = best;
    }
    return { assign, centers, dim };
  }

  // «Pinta con lo que tienes»: cada píxel toma la témpera más parecida de las que
  // la persona marcó; luego se usan solo las k más frecuentes.
  function quantizeCaja(px, empty, cols, rows, F, k) {
    let allowed = [...S.caja].sort((a, b) => a - b);
    if (!allowed.length) allowed = TEMPERAS.map((_, i) => i);
    const labs = allowed.map((i) => rgb2lab(TEMPERAS[i][1]));
    const memo = new Map();
    const nearestOf = (r, g, b) => {
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let v = memo.get(key);
      if (v !== undefined) return v;
      const L = rgb2lab([r, g, b]);
      let best = 0, bd = Infinity;
      for (let j = 0; j < labs.length; j++) {
        const d = (L[0] - labs[j][0]) ** 2 + (L[1] - labs[j][1]) ** 2 + (L[2] - labs[j][2]) ** 2;
        if (d < bd) { bd = d; best = j; }
      }
      memo.set(key, best);
      return best;
    };
    const fw = cols * F, nk = allowed.length;
    const grid = new Int16Array(cols * rows).fill(-1);
    const votes = new Int32Array(nk + 1);
    const half = (F * F) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        votes.fill(0);
        for (let dy = 0; dy < F; dy++) {
          const row = (r * F + dy) * fw + c * F;
          for (let dx = 0; dx < F; dx++) {
            const i = row + dx;
            if (empty[i]) { votes[nk]++; continue; }
            votes[nearestOf(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])]++;
          }
        }
        if (votes[nk] >= half) continue;
        let best = 0;
        for (let j = 1; j < nk; j++) if (votes[j] > votes[best]) best = j;
        grid[r * cols + c] = best;
      }
    }
    // Quedarse con las k témperas más usadas (y quitar las que casi no aparecen).
    const counts = new Array(nk).fill(0);
    for (const v of grid) if (v >= 0) counts[v]++;
    const total = counts.reduce((a, b) => a + b, 0);
    const minCount = Math.max(2, Math.round(total * 0.005));
    let kept = [...Array(nk).keys()].filter((j) => counts[j] > 0).sort((a, b) => counts[b] - counts[a]);
    kept = kept.filter((j, pos) => pos < 2 || counts[j] >= minCount).slice(0, Math.max(1, k));
    const de = (a, b) => (labs[a][0] - labs[b][0]) ** 2 + (labs[a][1] - labs[b][1]) ** 2 + (labs[a][2] - labs[b][2]) ** 2;
    const remap = new Int16Array(nk).fill(-1);
    for (let j = 0; j < nk; j++) {
      if (kept.includes(j)) { remap[j] = kept.indexOf(j); continue; }
      let bestPos = 0, bd = Infinity;
      kept.forEach((kj, pos) => { const d = de(j, kj); if (d < bd) { bd = d; bestPos = pos; } });
      remap[j] = bestPos;
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] >= 0) grid[i] = remap[grid[i]];
    const finalCounts = new Array(kept.length).fill(0);
    for (const v of grid) if (v >= 0) finalCounts[v]++;
    const palette = kept.map((j, pos) => ({ rgb: TEMPERAS[allowed[j]][1], name: TEMPERAS[allowed[j]][0], count: finalCounts[pos] }));
    return { grid, palette };
  }

  // Cada cuadro toma el color que más se repite entre sus F×F píxeles finos.
  // Así los bordes mezclados (antialias) no crean colores falsos.
  function quantize(px, empty, cols, rows, F, mode, k) {
    if (mode === 'caja') return quantizeCaja(px, empty, cols, rows, F, k);
    const madera = mode === 'madera';
    if (madera) k = Math.min(k, WOOD.length);
    const fw = cols * F;
    const cl = cluster(px, empty, fw * rows * F, madera, k);
    const nk = cl.centers.length;
    const grid = new Int16Array(cols * rows).fill(-1);
    if (!nk) return { grid, palette: [] };

    const votes = new Int32Array(nk + 1);
    const half = (F * F) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        votes.fill(0);
        for (let dy = 0; dy < F; dy++) {
          const row = (r * F + dy) * fw + c * F;
          for (let dx = 0; dx < F; dx++) {
            const a = cl.assign[row + dx];
            votes[a < 0 ? nk : a]++;
          }
        }
        if (votes[nk] >= half) continue;
        let best = 0;
        for (let j = 1; j < nk; j++) if (votes[j] > votes[best]) best = j;
        grid[r * cols + c] = best;
      }
    }

    const counts = new Array(nk).fill(0);
    for (const v of grid) if (v >= 0) counts[v]++;
    const center = (c) => cl.centers[c];

    // Une colores casi iguales y colores con muy pocos cuadros (restos de bordes).
    const labs = cl.centers.map((c) => (cl.dim === 3 ? rgb2lab(c) : [(c[0] * 100) / 255, 0, 0]));
    const de = (a, b) => Math.hypot(labs[a][0] - labs[b][0], labs[a][1] - labs[b][1], labs[a][2] - labs[b][2]);
    const mergeInto = (from, to) => {
      for (let i = 0; i < grid.length; i++) if (grid[i] === from) grid[i] = to;
      counts[to] += counts[from];
      counts[from] = 0;
    };
    const total = counts.reduce((a, b) => a + b, 0);
    const minCount = Math.max(2, Math.round(total * 0.005));
    for (;;) {
      const alive = [...Array(nk).keys()].filter((c) => counts[c] > 0);
      if (alive.length <= 2) break;
      let pair = null, pd = 10;
      for (const a of alive) for (const b of alive) if (a < b) { const d = de(a, b); if (d < pd) { pd = d; pair = [a, b]; } }
      if (pair) {
        const [a, b] = pair;
        if (counts[a] >= counts[b]) mergeInto(b, a); else mergeInto(a, b);
        continue;
      }
      const small = alive.filter((c) => counts[c] < minCount).sort((a, b) => counts[a] - counts[b])[0];
      if (small === undefined) break;
      let target = -1, bd = Infinity;
      for (const c of alive) if (c !== small) { const d = de(small, c); if (d < bd) { bd = d; target = c; } }
      mergeInto(small, target);
    }

    const order = [...Array(nk).keys()].filter((c) => counts[c] > 0);
    const palette = [];
    if (madera) {
      order.sort((a, b) => center(b)[0] - center(a)[0]); // de claro a oscuro
      const m = order.length;
      order.forEach((c, pos) => {
        const wi = m === 1 ? 0 : Math.round((pos * (WOOD.length - 1)) / (m - 1));
        palette.push({ rgb: WOOD[wi], name: WOOD_NAMES[wi], count: counts[c] });
      });
    } else {
      order.sort((a, b) => counts[b] - counts[a]);
      const used = {};
      order.forEach((c) => {
        const rgb = center(c).map((v) => Math.round(v));
        let name = nearestName(rgb);
        used[name] = (used[name] || 0) + 1;
        if (used[name] > 1) name += ' ' + used[name];
        palette.push({ rgb, name, count: counts[c] });
      });
    }
    const remap = new Int16Array(nk).fill(-1);
    order.forEach((c, pos) => { remap[c] = pos; });
    for (let i = 0; i < grid.length; i++) if (grid[i] >= 0) grid[i] = remap[grid[i]];
    return { grid, palette };
  }

  /*
   * Convierte una capa en piezas. Cada pieza es un palito (o un trozo) que recorre
   * una "línea" (fila si es horizontal, columna si es vertical).
   *   enteros: palitos de L cuadros colocados como ladrillos; se pintan por tramos.
   *   tiras:   trozos de un solo color, cortados donde cambia el color.
   *   cuadros: un trozo cuadrado por celda.
   * rs/re indican si el inicio/fin conserva la punta redondeada del palito.
   */
  function buildPieces(grid, mask, cols, rows, mode, orient, L, maxLen, k) {
    const H = orient === 'h';
    const nLines = H ? rows : cols, nPos = H ? cols : rows;
    const at = (line, pos) => (H ? line * cols + pos : pos * cols + line);
    const pieces = [];
    for (let line = 0; line < nLines; line++) {
      let pos = 0;
      while (pos < nPos) {
        if (!mask[at(line, pos)]) { pos++; continue; }
        let e = pos;
        while (e < nPos && mask[at(line, e)]) e++;
        // Tramo continuo [pos, e) dentro de la figura.
        if (mode === 'enteros') {
          const offset = ((line + k) % 2) * Math.floor(L / 2); // desfase tipo ladrillo
          let s = pos;
          while (s < e) {
            const phase = (((s - offset) % L) + L) % L;
            const nb = s + (L - phase); // siguiente unión natural entre palitos
            const t = Math.min(nb, e);
            const len = t - s;
            let rs, re;
            if (len >= L) { rs = true; re = true; }
            else {
              // Un trozo cortado conserva una sola punta: mejor hacia el borde de la figura.
              const edgeS = s === pos, edgeE = t === e;
              if (edgeS && !edgeE) { rs = true; re = false; }
              else if (edgeE && !edgeS) { rs = false; re = true; }
              else if (phase === 0) { rs = true; re = false; }
              else if (t === nb) { rs = false; re = true; }
              else { rs = true; re = false; }
            }
            pieces.push({ line, pos: s, len, rs, re, color: -1, k });
            s = t;
          }
        } else {
          let s = pos;
          while (s < e) {
            const v = grid[at(line, s)];
            let t = s;
            while (t < e && grid[at(line, t)] === v) t++;
            const runLen = t - s;
            const max = mode === 'cuadros' ? 1 : maxLen;
            const parts = Math.ceil(runLen / max);
            let p0 = s;
            for (let i = 0; i < parts; i++) {
              const len = Math.floor(runLen / parts) + (i < runLen % parts ? 1 : 0);
              const p1 = p0 + len;
              let rs = false, re = false;
              if (mode === 'tiras') {
                rs = p0 === pos; re = p1 === e;
                if (rs && re && len < L) re = false; // un trozo corto solo tiene una punta
              }
              pieces.push({ line, pos: p0, len, rs, re, color: v, k });
              p0 = p1;
            }
            s = t;
          }
        }
        pos = e;
      }
    }
    return pieces;
  }

  // Cuántos palitos hacen falta para cortar estas piezas (primer ajuste decreciente).
  function sticksNeeded(lengths, cap0) {
    if (!lengths.length) return 0;
    const cap = cap0 + KERF;
    if (lengths.every((L) => L === lengths[0])) {
      const per = Math.max(1, Math.floor(cap / (lengths[0] + KERF)));
      return Math.ceil(lengths.length / per);
    }
    lengths.sort((a, b) => b - a);
    const rem = [];
    let first = 0;
    outer: for (const L of lengths) {
      const need = L + KERF;
      for (let i = first; i < rem.length; i++) {
        if (rem[i] >= need) { rem[i] -= need; continue outer; }
      }
      rem.push(cap - need);
      while (first < rem.length && rem[first] < 2 + KERF) first++;
    }
    return rem.length;
  }

  const cellAt = (R, p, i) => (R.orient === 'h' ? { r: p.line, c: p.pos + i } : { r: p.pos + i, c: p.line });
  function colorOf(R, p, i) {
    if (p.color >= 0) return p.color;
    const { r, c } = cellAt(R, p, i);
    return R.grid[r * R.cols + c];
  }

  // Parte pesada (reducir la imagen y elegir colores). Se guarda para no repetirla
  // cuando solo cambian alturas, forma de armar o correcciones a mano.
  let Q = null;
  function quantized(cols, rows) {
    const key = [S.srcId, cols, rows, S.colorMode, S.colors, S.quitarFondo, S.tol,
      S.colorMode === 'caja' ? [...S.caja].sort((a, b) => a - b).join('.') : ''].join('|');
    if (Q && Q.key === key) return Q;
    // Sub-muestreo: F×F píxeles finos por cuadro para votar el color.
    const F = clamp(Math.floor(Math.sqrt(250000 / (cols * rows))), 3, 5);
    const px = downscale(S.src, cols * F, rows * F);
    const empty = backgroundMask(px, cols * F, rows * F, S.quitarFondo, S.tol);
    const q = quantize(px, empty, cols, rows, F, S.colorMode, S.colors);
    Q = { key, grid: q.grid, palette: q.palette };
    return Q;
  }

  function compute() {
    if (!S.src) { R = null; return; }
    const cols = S.cols;
    const rows = clamp(Math.round((cols * S.src.height) / S.src.width), 1, 240);
    const q = quantized(cols, rows);
    const grid = q.grid.slice();
    const palette = q.palette.map((p) => ({ ...p }));

    // Correcciones a mano: valen mientras no cambie la imagen, el detalle o los colores.
    if (S.editsKey !== q.key) { S.edits = new Map(); S.undo = []; S.editsKey = q.key; }
    for (const [i, v] of S.edits) if (i < grid.length && v < palette.length) grid[i] = v;

    // Alturas por color: si cambian los colores, se recalculan automáticamente
    // (el color más grande queda como base y el resto sube una capa).
    const sig = palette.map((p) => hex(p.rgb)).join(',');
    if (sig !== S.heightsSig) {
      S.heightsSig = sig;
      let big = 0;
      palette.forEach((p, i) => { if (p.count > palette[big].count) big = i; });
      S.heights = palette.map((p, i) => (i === big ? 0 : 1));
    }
    const heights = S.profundidad ? S.heights.slice() : palette.map(() => 0);

    const L = Math.max(2, Math.round(S.largo / S.ancho));
    const maxLen = Math.max(1, Math.min(L, Math.floor(S.util / S.ancho)));
    const nLayers = 1 + (palette.length ? Math.max(0, ...heights) : 0);
    const layers = [];
    for (let k = 0; k < nLayers; k++) {
      const mask = new Uint8Array(cols * rows);
      for (let i = 0; i < mask.length; i++) mask[i] = grid[i] >= 0 && heights[grid[i]] >= k ? 1 : 0;
      layers.push(buildPieces(grid, mask, cols, rows, S.pieza, S.orient, L, maxLen, k));
    }

    const base = { cols, rows, grid, orient: S.orient };
    palette.forEach((p) => { p.cells = 0; p.pieces = 0; p.sticks = 0; });
    const lens = palette.map(() => []);
    const cutLens = [];
    let sticks = 0, nPieces = 0;
    for (const layer of layers) {
      for (const p of layer) {
        nPieces++;
        for (let i = 0; i < p.len; i++) palette[colorOf(base, p, i)].cells++;
        if (S.pieza === 'enteros') {
          if (p.len >= L) sticks++; else cutLens.push(p.len * S.ancho);
        } else {
          palette[p.color].pieces++;
          lens[p.color].push(p.len * S.ancho);
        }
      }
    }
    if (S.pieza === 'enteros') sticks += sticksNeeded(cutLens, L * S.ancho);
    else palette.forEach((p, i) => { p.sticks = sticksNeeded(lens[i], S.util); sticks += p.sticks; });

    // Tamaño real: solo el área que tiene piezas.
    let minR = rows, maxR = -1, minC = cols, maxC = -1;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] < 0) continue;
      const r = (i / cols) | 0, c = i % cols;
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (c < minC) minC = c; if (c > maxC) maxC = c;
    }

    R = {
      cols, rows, grid, palette, layers, heights, L,
      sticks, nPieces,
      usedCols: maxC >= 0 ? maxC - minC + 1 : 0,
      usedRows: maxR >= 0 ? maxR - minR + 1 : 0,
      minC: maxC >= 0 ? minC : 0,
      minR: maxR >= 0 ? minR : 0,
      ancho: S.ancho, grosor: S.grosor, largo: S.largo, stick: S.stick,
      pieza: S.pieza, orient: S.orient, colorMode: S.colorMode, edited: S.edits.size > 0,
    };
    if (S.planLayer >= nLayers) S.planLayer = 0;
    window.PalitosR = R;
    window.dispatchEvent(new CustomEvent('palitos:result'));
  }

  // ----------------------------------------------------------------- dibujo
  function pieceBox(R, p, cell, ox, oy) {
    const g = cell >= 6 ? Math.max(0.6, cell * 0.06) : 0;
    let x, y, w, h;
    if (R.orient === 'h') { x = ox + p.pos * cell; y = oy + p.line * cell; w = p.len * cell; h = cell; }
    else { x = ox + p.line * cell; y = oy + p.pos * cell; w = cell; h = p.len * cell; }
    return { x: x + g / 2, y: y + g / 2, w: w - g, h: h - g };
  }

  // Contorno de un palito: rectángulo con puntas redondeadas donde corresponde.
  function stickPath(ctx, b, horiz, rs, re) {
    const { x, y, w, h } = b;
    ctx.beginPath();
    if (horiz) {
      const r = h / 2;
      const x0 = x + (rs ? r : 0), x1 = x + w - (re ? r : 0);
      ctx.moveTo(x0, y);
      if (re) { ctx.lineTo(x1, y); ctx.arc(x1, y + r, r, -Math.PI / 2, Math.PI / 2); }
      else { ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); }
      ctx.lineTo(x0, y + h);
      if (rs) ctx.arc(x0, y + r, r, Math.PI / 2, Math.PI * 1.5);
      else { ctx.lineTo(x, y + h); ctx.lineTo(x, y); }
    } else {
      const r = w / 2;
      const y0 = y + (rs ? r : 0), y1 = y + h - (re ? r : 0);
      ctx.moveTo(x + w, y0);
      if (re) { ctx.lineTo(x + w, y1); ctx.arc(x + r, y1, r, 0, Math.PI); }
      else { ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); }
      ctx.lineTo(x, y0);
      if (rs) ctx.arc(x + r, y0, r, Math.PI, Math.PI * 2);
      else { ctx.lineTo(x, y); ctx.lineTo(x + w, y); }
    }
    ctx.closePath();
  }

  // opt: { plano: bool, ghost: bool, k: número de capa }
  function drawPieces(ctx, R, pieces, cell, ox, oy, opt) {
    const horiz = R.orient === 'h';
    const round = cell >= 5;

    // Sombra de las capas elevadas (da sensación de profundidad en 2D).
    if (!opt.plano && opt.k > 0) {
      const s = Math.max(1, cell * 0.16);
      ctx.fillStyle = 'rgba(40,20,5,0.35)';
      for (const p of pieces) {
        const b = pieceBox(R, p, cell, ox + s, oy + s);
        stickPath(ctx, b, horiz, round && p.rs, round && p.re);
        ctx.fill();
      }
    }

    for (const p of pieces) {
      const b = pieceBox(R, p, cell, ox, oy);
      ctx.save();
      if (opt.ghost) ctx.globalAlpha = 0.2;
      stickPath(ctx, b, horiz, round && p.rs, round && p.re);
      ctx.clip();
      for (let i = 0; i < p.len; i++) {
        const { r, c } = cellAt(R, p, i);
        ctx.fillStyle = hex(R.palette[colorOf(R, p, i)].rgb);
        ctx.fillRect(ox + c * cell - 0.5, oy + r * cell - 0.5, cell + 1, cell + 1);
      }
      if (!opt.plano && cell >= 6) {
        // Veta de la madera a lo largo del palito, brillo y sombra.
        const seed = ((p.line * 73856093) ^ (p.pos * 19349663) ^ (opt.k * 83492791)) >>> 0;
        const thick = horiz ? b.h : b.w;
        ctx.strokeStyle = 'rgba(70,35,10,0.14)';
        ctx.lineWidth = Math.max(0.5, cell * 0.04);
        ctx.beginPath();
        for (let j = 0; j < 3; j++) {
          const off = thick * (0.25 + 0.25 * j) + (((seed >> (j * 3)) & 7) - 3.5) * thick * 0.03;
          const slope = (((seed >> (j + 9)) & 3) - 1.5) * thick * 0.05;
          if (horiz) { ctx.moveTo(b.x, b.y + off); ctx.lineTo(b.x + b.w, b.y + off + slope); }
          else { ctx.moveTo(b.x + off, b.y); ctx.lineTo(b.x + off + slope, b.y + b.h); }
        }
        ctx.stroke();
        const e = Math.max(1, thick * 0.13);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        if (horiz) ctx.fillRect(b.x, b.y, b.w, e); else ctx.fillRect(b.x, b.y, e, b.h);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        if (horiz) ctx.fillRect(b.x, b.y + b.h - e, b.w, e); else ctx.fillRect(b.x + b.w - e, b.y, e, b.h);
      }
      ctx.restore();
      if (!opt.ghost && cell >= 4) {
        stickPath(ctx, b, horiz, round && p.rs, round && p.re);
        ctx.strokeStyle = opt.plano ? 'rgba(0,0,0,0.6)' : 'rgba(70,40,15,0.5)';
        ctx.lineWidth = Math.max(0.6, cell * 0.045);
        ctx.stroke();
      }
    }

    if (opt.plano && !opt.ghost && cell >= 14) {
      ctx.font = `600 ${Math.round(cell * 0.45)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = (ci, x, y) => {
        ctx.fillStyle = lum(R.palette[ci].rgb) > 140 ? '#1f1b16' : '#ffffff';
        ctx.fillText(String(ci + 1), x, y);
      };
      for (const p of pieces) {
        if (p.color >= 0) {
          const { r, c } = cellAt(R, p, 0);
          const cx = horiz ? (p.pos + p.len / 2) * cell : (c + 0.5) * cell;
          const cy = horiz ? (r + 0.5) * cell : (p.pos + p.len / 2) * cell;
          label(p.color, ox + cx, oy + cy + 0.5);
        } else {
          for (let i = 0; i < p.len; i++) {
            const { r, c } = cellAt(R, p, i);
            label(colorOf(R, p, i), ox + (c + 0.5) * cell, oy + (r + 0.5) * cell + 0.5);
          }
        }
      }
    }
  }

  function drawRulers(ctx, R, cell, M) {
    ctx.fillStyle = '#6b6258';
    ctx.font = `${clamp(Math.round(cell * 0.5), 9, 12)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = cell >= 18 ? 1 : cell >= 9 ? 5 : 10;
    for (let c = 0; c < R.cols; c++) {
      if (c === 0 || (c + 1) % step === 0) ctx.fillText(String(c + 1), M + c * cell + cell / 2, M / 2);
    }
    for (let r = 0; r < R.rows; r++) {
      if (r === 0 || (r + 1) % step === 0) ctx.fillText(String(r + 1), M / 2, M + r * cell + cell / 2);
    }
  }

  function drawPlanGrid(ctx, R, cell, ox, oy) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox, oy, R.cols * cell, R.rows * cell);
    if (cell < 6) return;
    ctx.strokeStyle = 'rgba(0,0,0,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= R.cols; c++) { ctx.moveTo(ox + c * cell + 0.5, oy); ctx.lineTo(ox + c * cell + 0.5, oy + R.rows * cell); }
    for (let r = 0; r <= R.rows; r++) { ctx.moveTo(ox, oy + r * cell + 0.5); ctx.lineTo(ox + R.cols * cell, oy + r * cell + 0.5); }
    ctx.stroke();
  }

  function drawPlanLayer(ctx, R, k, cell, M) {
    drawRulers(ctx, R, cell, M);
    drawPlanGrid(ctx, R, cell, M, M);
    if (k > 0) drawPieces(ctx, R, R.layers[k - 1], cell, M, M, { plano: true, ghost: true, k: k - 1 });
    drawPieces(ctx, R, R.layers[k], cell, M, M, { plano: true, ghost: false, k });
  }

  // Plano con números (siempre visible bajo los ajustes).
  let planGeom = { cell: 0, M: 28 };
  function render() {
    const cv = $('#out'), wrap = $('#canvasWrap'), d3 = $('#detail3d');
    if (S.editMode) S.planView = 'plano';
    const is3d = S.planView === '3d';
    renderLayerTabs();
    renderHero();
    renderEditBar();
    $$('[data-pv]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pv === S.planView)));
    $('#viewer').classList.toggle('is-3d', is3d);
    wrap.classList.toggle('editing', S.editMode);
    $('#viewHint').hidden = !is3d || !R;
    if (!R) {
      cv.hidden = true; d3.hidden = true; $('#empty').hidden = false;
      $('#stats').innerHTML = ''; $('#legend').innerHTML = ''; $('#note').textContent = '';
      return;
    }
    $('#empty').hidden = true;

    if (is3d) {
      // Vista 3D grande sobre la base de cartón (la dibuja vista3d.js).
      cv.hidden = true;
      d3.hidden = false;
      window.dispatchEvent(new CustomEvent('palitos:detail3d'));
      renderInfo(false);
      return;
    }
    d3.hidden = true;
    cv.hidden = false;

    const M = 28;
    const avail = wrap.clientWidth - 26 - M;
    const fitCell = clamp(Math.floor(avail / R.cols), 2, 48);
    const cell = clamp(Math.round(fitCell * S.planZoom), 2, 120);
    planGeom = { cell, M };
    const cssW = R.cols * cell + M, cssH = R.rows * cell + M;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);
    cv.style.width = cssW + 'px';
    cv.style.height = cssH + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);
    drawPlanLayer(ctx, R, S.planLayer, cell, M);
    renderInfo(cell < 14);
  }

  // Imagen fija del mosaico en el título: se ve al instante mientras carga el 3D,
  // y se queda si el navegador no puede mostrar 3D.
  function renderHero() {
    const c = $('#hero2d'), stage = $('#heroStage');
    if (!c || !stage) return;
    if (!R || !R.nPieces) { c.width = 0; c.height = 0; return; }
    const size = Math.min(stage.clientWidth, stage.clientHeight) || 240;
    const cell = Math.max(1, Math.floor((size * 0.92) / Math.max(R.usedCols, R.usedRows)));
    const w = R.usedCols * cell, h = R.usedRows * cell;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    R.layers.forEach((pieces, k) => drawPieces(ctx, R, pieces, cell, -R.minC * cell, -R.minR * cell, { plano: false, ghost: false, k }));
  }

  function renderLayerTabs() {
    const el = $('#layerTabs');
    if (!R || R.layers.length < 2 || S.planView === '3d') { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = R.layers.map((_, k) =>
      `<button type="button" data-layer="${k}" aria-pressed="${k === S.planLayer}">Capa ${k + 1}${k === 0 ? ' (base)' : ''}</button>`).join('');
  }

  function renderInfo(numbersHidden) {
    const n = R.layers.length;
    const enteros = R.pieza === 'enteros';
    const buy = Math.ceil(R.sticks * 1.1);
    $('#stats').innerHTML = `
      <div class="stat"><b>${cm(R.usedCols * R.ancho)} × ${cm(R.usedRows * R.ancho)} cm</b><span>tamaño final</span></div>
      <div class="stat"><b>${fmt(R.sticks)}</b><span>palitos necesarios</span></div>
      <div class="stat"><b>${fmt(R.nPieces)}</b><span>${enteros ? 'palitos y trozos a pegar' : 'piezas a pegar'}</span></div>
      <div class="stat"><b>${R.palette.length}</b><span>${R.colorMode === 'madera' ? 'tonos' : 'colores'}</span></div>
      <div class="stat"><b>${n} ${n === 1 ? 'capa' : 'capas'}</b><span>${mmFmt(n * R.grosor)} mm de relieve</span></div>`;

    const notes = [];
    if (!R.nPieces) notes.push('No quedó ninguna pieza: prueba a desactivar "Quitar fondo" o bajar la tolerancia.');
    if (enteros) notes.push(`Cada palito entero cubre ${R.L} cuadros de ${R.ancho} mm; se pinta por tramos siguiendo los números del plano.`);
    notes.push(`Compra unos ${fmt(buy)} palitos (10 % extra por roturas).`);
    notes.push(`Base de cartón de ${cm(R.cols * R.ancho)} × ${cm(R.rows * R.ancho)} cm.`);
    if (n > 1) notes.push('Las capas de arriba se pegan sobre la base siguiendo el plano de cada capa.');
    if (numbersHidden) notes.push('Para ver los números, acerca el plano con el botón «+» o descarga la guía.');
    $('#note').textContent = notes.join(' ');

    const prof = S.profundidad;
    const heightSel = (i) => `<select data-height="${i}" aria-label="Altura de ${R.palette[i].name}">${
      [...Array(MAX_EXTRA + 1).keys()].map((h) => `<option value="${h}"${R.heights[i] === h ? ' selected' : ''}>${h === 0 ? 'Base' : '+' + h + (h === 1 ? ' capa' : ' capas')}</option>`).join('')
    }</select>`;
    const rows = R.palette.map((c, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td><span class="sw" style="background:${hex(c.rgb)}"></span>${c.name} ${R.colorMode === 'pintado' ? `<code>${hex(c.rgb)}</code>` : ''}</td>
        ${prof ? `<td>${heightSel(i)}</td>` : ''}
        <td class="num">${fmt(c.cells)}</td>
        ${enteros ? '' : `<td class="num">${fmt(c.pieces)}</td><td class="num">${fmt(c.sticks)}</td>`}
      </tr>`).join('');
    const paintWord = R.colorMode === 'madera' ? 'teñir' : 'pintar';
    $('#legend').innerHTML = R.palette.length ? `
      <table>
        <thead><tr>
          <th class="num">N.º</th><th>${R.colorMode === 'madera' ? 'Tono' : 'Color'}</th>
          ${prof ? '<th>Altura</th>' : ''}
          <th class="num">Cuadros a ${paintWord}</th>
          ${enteros ? '' : '<th class="num">Piezas</th><th class="num">Palitos</th>'}
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>` : '';
  }

  // Barra del pincel: un botón por color + borrar.
  function renderEditBar() {
    const bar = $('#editBar');
    $('#editBtn').setAttribute('aria-pressed', String(S.editMode));
    bar.hidden = !S.editMode || !R;
    if (bar.hidden) return;
    if (S.brush >= R.palette.length) S.brush = 0;
    const chip = (v, label, bg) => `<button type="button" data-brush="${v}" aria-pressed="${S.brush === v}">` +
      `<span class="dot" style="background:${bg}">${v < 0 ? '×' : ''}</span>${label}</button>`;
    $('#brushChips').innerHTML = R.palette.map((p, i) => chip(i, `${i + 1}. ${p.name}`, hex(p.rgb))).join('') +
      chip(-1, 'Borrar', '#ffffff');
    $('#undoBtn').disabled = !S.undo.length;
  }

  // Imagen del mosaico (vista real, fondo transparente), recortada a la figura.
  function renderMosaicImage(R, maxPx) {
    const cell = Math.max(2, Math.floor(maxPx / Math.max(R.usedCols, R.usedRows, 1)));
    const c = document.createElement('canvas');
    c.width = Math.max(1, R.usedCols * cell);
    c.height = Math.max(1, R.usedRows * cell);
    const ctx = c.getContext('2d');
    R.layers.forEach((pieces, k) => drawPieces(ctx, R, pieces, cell, -R.minC * cell, -R.minR * cell, { plano: false, ghost: false, k }));
    return c;
  }

  function exportPNG() {
    if (!R || !R.nPieces) return;
    const n = R.layers.length;
    const cell = clamp(Math.floor(4000 / Math.max(R.cols, R.rows)), 14, 28);
    const M = 32;
    const titleH = 44;
    const secH = titleH + M + R.rows * cell + 24;
    const legendH = 120 + R.palette.length * 30;
    const W = Math.max(R.cols * cell + M + 20, 720);
    const H = secH * n + legendH;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    for (let k = 0; k < n; k++) {
      const y0 = k * secH;
      ctx.fillStyle = '#1f1b16';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(n > 1 ? `Capa ${k + 1} de ${n}${k === 0 ? ' (base)' : ': pégala encima de la capa ' + k}` : 'Plano', 20, y0 + 30);
      ctx.save();
      ctx.translate(0, y0 + titleH);
      drawPlanLayer(ctx, R, k, cell, M);
      ctx.restore();
    }

    let y = n * secH + 30;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#1f1b16';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText('Mosaico de palitos: materiales', 20, y);
    y += 28;
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`Tamaño ${cm(R.usedCols * R.ancho)} × ${cm(R.usedRows * R.ancho)} cm · ${n} ${n === 1 ? 'capa' : 'capas'} · ${fmt(R.sticks)} palitos · ${fmt(R.nPieces)} piezas · cuadro de ${R.ancho} mm`, 20, y);
    y += 30;
    R.palette.forEach((p, i) => {
      ctx.fillStyle = hex(p.rgb);
      ctx.fillRect(20, y - 16, 22, 22);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.strokeRect(20.5, y - 15.5, 21, 21);
      ctx.fillStyle = '#1f1b16';
      const alt = n > 1 ? ` · altura ${R.heights[i] === 0 ? 'base' : '+' + R.heights[i]}` : '';
      const extra = R.pieza === 'enteros' ? '' : ` · ${fmt(p.pieces)} piezas · ${fmt(p.sticks)} palitos`;
      ctx.fillText(`${i + 1}. ${p.name}${R.colorMode === 'pintado' ? ' (' + hex(p.rgb) + ')' : ''}${alt} · ${fmt(p.cells)} cuadros${extra}`, 52, y);
      y += 30;
    });

    c.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'plano-mosaico.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }

  // ------------------------------------------------------------- ejemplos
  function sample(name) {
    const c = document.createElement('canvas');
    c.width = c.height = 400;
    const x = c.getContext('2d');
    if (name === 'corazon') {
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 400, 400);
      x.fillStyle = '#d62839';
      x.beginPath();
      x.moveTo(200, 350);
      x.bezierCurveTo(60, 255, 30, 150, 105, 90);
      x.bezierCurveTo(155, 55, 200, 95, 200, 130);
      x.bezierCurveTo(200, 95, 245, 55, 295, 90);
      x.bezierCurveTo(370, 150, 340, 255, 200, 350);
      x.fill();
      x.fillStyle = '#f49cb0';
      x.beginPath(); x.ellipse(135, 135, 26, 16, -0.6, 0, Math.PI * 2); x.fill();
    } else if (name === 'casa') {
      x.fillStyle = '#8fd3f4'; x.fillRect(0, 0, 400, 400);
      x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(320, 85, 40, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#4caf50'; x.fillRect(0, 305, 400, 95);
      x.fillStyle = '#f1d9a7'; x.fillRect(100, 185, 200, 130);
      x.fillStyle = '#c0392b';
      x.beginPath(); x.moveTo(80, 195); x.lineTo(200, 90); x.lineTo(320, 195); x.closePath(); x.fill();
      x.fillStyle = '#7b4a24'; x.fillRect(180, 240, 40, 75);
      x.fillStyle = '#2e86c1'; x.fillRect(120, 215, 40, 35); x.fillRect(240, 215, 40, 35);
    } else {
      x.fillStyle = '#ffcc00'; x.beginPath(); x.arc(200, 200, 170, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#222'; x.beginPath(); x.ellipse(140, 160, 18, 28, 0, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.ellipse(260, 160, 18, 28, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#222'; x.lineWidth = 18; x.lineCap = 'round';
      x.beginPath(); x.arc(200, 210, 100, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
      x.fillStyle = '#ff8a80'; x.beginPath(); x.arc(110, 240, 22, 0, Math.PI * 2); x.arc(290, 240, 22, 0, Math.PI * 2); x.fill();
    }
    return c;
  }

  // ---------------------------------------------------------- carga de imagen
  function showMsg(text) { const m = $('#msg'); m.textContent = text || ''; m.hidden = !text; }

  function setSource(canvas) {
    S.orig = canvas;
    applyCrop(null);
  }

  // Recorte en proporción (0..1) sobre la imagen original; null = imagen completa.
  function applyCrop(rect) {
    const o = S.orig;
    if (!o) return;
    S.crop = rect;
    if (rect) {
      const sx = Math.round(rect.x * o.width), sy = Math.round(rect.y * o.height);
      const sw = Math.max(1, Math.round(rect.w * o.width)), sh = Math.max(1, Math.round(rect.h * o.height));
      const c = document.createElement('canvas');
      c.width = sw; c.height = sh;
      c.getContext('2d').drawImage(o, sx, sy, sw, sh, 0, 0, sw, sh);
      S.src = c;
    } else {
      S.src = o;
    }
    S.srcId++;
    const t = $('#thumb');
    t.src = S.src.toDataURL();
    t.hidden = false;
    showMsg('');
    update();
  }

  function loadFile(f) {
    if (!f) return;
    if (!f.type.startsWith('image/')) { showMsg('Ese archivo no es una imagen.'); return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const max = 1600;
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      setSource(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); showMsg('No se pudo leer la imagen.'); };
    img.src = url;
  }

  // ------------------------------------------------------------- controles
  let pending = false;
  function update() {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; compute(); render(); }, 0);
  }

  function syncOutputs() {
    $('#cols').value = S.cols;
    $('#colors').value = S.colors;
    $('#tol').value = S.tol;
    $('#util').value = S.util;
    $('#largo').value = S.largo;
    $('#ancho').value = S.ancho;
    $('#grosor').value = S.grosor;
    $('#colsOut').textContent = S.cols;
    let colorsTxt = S.colors;
    if (S.colorMode === 'madera' && S.colors > WOOD.length) colorsTxt = `${WOOD.length} (máx. en madera)`;
    if (S.colorMode === 'caja' && S.colors > S.caja.size) colorsTxt = `${S.caja.size} (las de tu caja)`;
    $('#colorsOut').textContent = colorsTxt;
    $('#tolOut').textContent = S.tol;
    $('#caja').hidden = S.colorMode !== 'caja';
  }

  // Chips de la caja de témperas (marcar/desmarcar las que se tienen).
  function renderCajaChips() {
    $('#cajaChips').innerHTML = TEMPERAS.map(([name, rgb], i) =>
      `<label><input type="checkbox" data-tempera="${i}"${S.caja.has(i) ? ' checked' : ''}>` +
      `<span class="dot" style="background:${hex(rgb)}"></span>${name}</label>`).join('');
  }

  function applyDetail() {
    const p = detailToParams(S.detail);
    S.cols = p.cols;
    S.colors = p.colors;
    syncOutputs();
  }

  $('#detail').addEventListener('input', (e) => { S.detail = +e.target.value; applyDetail(); update(); });
  $('#stick').addEventListener('change', (e) => {
    S.stick = e.target.value;
    Object.assign(S, STICKS[S.stick]);
    syncOutputs();
    update();
  });
  $$('input[name="color"]').forEach((el) => el.addEventListener('change', () => {
    S.colorMode = el.value;
    if (S.colorMode === 'caja' && S.colors < 4) S.colors = Math.min(6, S.caja.size); // con témperas, mínimo útil
    syncOutputs();
    update();
  }));
  $$('input[name="pieza"]').forEach((el) => el.addEventListener('change', () => { S.pieza = el.value; update(); }));
  $$('input[name="orient"]').forEach((el) => el.addEventListener('change', () => { S.orient = el.value; update(); }));
  $('#bg').addEventListener('change', (e) => { S.quitarFondo = e.target.checked; update(); });
  $('#prof').addEventListener('change', (e) => { S.profundidad = e.target.checked; update(); });
  $('#cols').addEventListener('input', (e) => { S.cols = +e.target.value; syncOutputs(); update(); });
  $('#colors').addEventListener('input', (e) => { S.colors = +e.target.value; syncOutputs(); update(); });
  $('#tol').addEventListener('input', (e) => { S.tol = +e.target.value; syncOutputs(); update(); });
  const numField = (id, key, ok) => $(id).addEventListener('change', (e) => {
    const v = +e.target.value;
    if (Number.isFinite(v) && ok(v)) S[key] = v;
    syncOutputs(); update();
  });
  numField('#util', 'util', (v) => v >= 10 && v > S.ancho && v <= S.largo);
  numField('#largo', 'largo', (v) => v >= S.util && v > S.ancho * 2);
  numField('#ancho', 'ancho', (v) => v >= 3 && v < S.util);
  numField('#grosor', 'grosor', (v) => v > 0.3 && v <= 10);

  $('#legend').addEventListener('change', (e) => {
    const i = e.target.dataset.height;
    if (i === undefined) return;
    S.heights[+i] = +e.target.value;
    update();
  });
  $('#layerTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-layer]');
    if (!b) return;
    S.planLayer = +b.dataset.layer;
    render();
  });

  $$('[data-pv]').forEach((b) => b.addEventListener('click', () => {
    S.planView = b.dataset.pv;
    if (S.planView === '3d') S.editMode = false;
    render();
  }));
  $$('[data-sample]').forEach((b) => b.addEventListener('click', () => setSource(sample(b.dataset.sample))));

  // Caja de témperas
  $('#cajaChips').addEventListener('change', (e) => {
    const i = e.target.dataset.tempera;
    if (i === undefined) return;
    if (e.target.checked) S.caja.add(+i);
    else if (S.caja.size > 2) S.caja.delete(+i);
    else { e.target.checked = true; showToast('Deja al menos 2 colores marcados.'); return; }
    syncOutputs();
    update();
  });

  // Corregir a mano (pincel sobre el plano)
  $('#editBtn').addEventListener('click', () => {
    S.editMode = !S.editMode;
    render();
    if (S.editMode) $('#editBar').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  $('#editDone').addEventListener('click', () => { S.editMode = false; render(); });
  $('#brushChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-brush]');
    if (!b) return;
    S.brush = +b.dataset.brush;
    renderEditBar();
  });
  $('#undoBtn').addEventListener('click', () => {
    const stroke = S.undo.pop();
    if (!stroke) return;
    for (let j = stroke.length - 1; j >= 0; j--) {
      const [i, prev] = stroke[j];
      if (prev === undefined) S.edits.delete(i); else S.edits.set(i, prev);
    }
    update();
  });
  const planCv = $('#out');
  let painting = false, lastCell = -1;
  function cellFromEvent(e) {
    if (!R) return -1;
    const r = planCv.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left - planGeom.M) / planGeom.cell);
    const rr = Math.floor((e.clientY - r.top - planGeom.M) / planGeom.cell);
    if (c < 0 || rr < 0 || c >= R.cols || rr >= R.rows) return -1;
    return rr * R.cols + c;
  }
  function paintAt(e) {
    const i = cellFromEvent(e);
    if (i < 0 || i === lastCell) return;
    lastCell = i;
    if (R.grid[i] === S.brush) return;
    const stroke = S.undo[S.undo.length - 1];
    stroke.push([i, S.edits.has(i) ? S.edits.get(i) : undefined]);
    S.edits.set(i, S.brush);
    update();
  }
  planCv.addEventListener('pointerdown', (e) => {
    if (!S.editMode || !R) return;
    e.preventDefault();
    painting = true;
    lastCell = -1;
    S.undo.push([]);
    try { planCv.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
    paintAt(e);
  });
  planCv.addEventListener('pointermove', (e) => { if (painting) paintAt(e); });
  const endPaint = () => {
    if (painting && S.undo.length && !S.undo[S.undo.length - 1].length) S.undo.pop();
    painting = false;
    lastCell = -1;
    renderEditBar();
  };
  planCv.addEventListener('pointerup', endPaint);
  planCv.addEventListener('pointercancel', endPaint);

  // Acercar / alejar el plano y pantalla completa
  $('#zoomCtl').addEventListener('click', (e) => {
    const b = e.target.closest('[data-zoom]');
    if (!b) return;
    const d = +b.dataset.zoom;
    const steps = [1, 1.5, 2, 3, 4, 6];
    let idx = steps.findIndex((z) => z >= S.planZoom - 0.01);
    if (idx < 0) idx = 0;
    S.planZoom = d === 0 ? 1 : steps[clamp(idx + d, 0, steps.length - 1)];
    render();
  });
  const viewer = $('#viewer');
  function setMax(on) {
    viewer.classList.toggle('is-max', on);
    $('#maxBtn').setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
    document.body.style.overflow = on ? 'hidden' : '';
    setTimeout(render, 50);
  }
  $('#maxBtn').addEventListener('click', () => {
    const on = !viewer.classList.contains('is-max');
    setMax(on);
    try {
      if (on && viewer.requestFullscreen) viewer.requestFullscreen().catch(() => {});
      else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch (_) { /* el modo con clase basta */ }
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && viewer.classList.contains('is-max')) setMax(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && viewer.classList.contains('is-max') && !document.fullscreenElement) setMax(false);
  });

  // Aviso flotante breve
  let toastTimer = null;
  function showToast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  // Nombre de los palitos según el país de quien visita (por zona horaria o idioma).
  const PALETA_TZ = /Mexico|Monterrey|Merida|Cancun|Matamoros|Chihuahua|Hermosillo|Mazatlan|Tijuana|Bahia_Banderas|Ojinaga|Bogota|Caracas|Guatemala|Tegucigalpa|El_Salvador|Managua|Costa_Rica|Panama|Santo_Domingo|Puerto_Rico|Havana/;
  const HELADO_TZ = /Argentina|Buenos_Aires|Santiago|Punta_Arenas|Montevideo|Asuncion|La_Paz|Guayaquil|Galapagos|Madrid|Canary|Ceuta/;
  const PALETA_CC = ['MX', 'CO', 'VE', 'GT', 'HN', 'SV', 'NI', 'CR', 'PA', 'DO', 'PR', 'CU'];
  function detectNoun() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      if (/Lima/.test(tz)) return 'chupete';
      if (PALETA_TZ.test(tz)) return 'paleta';
      if (HELADO_TZ.test(tz)) return 'helado';
    } catch (_) { /* sin zona horaria */ }
    const langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
    for (const l of langs) {
      const m = /^es-([A-Za-z]{2})$/.exec(l || '');
      if (!m) continue;
      const cc = m[1].toUpperCase();
      if (cc === 'PE') return 'chupete';
      return PALETA_CC.includes(cc) ? 'paleta' : 'helado';
    }
    return 'chupete';
  }
  S.noun = detectNoun();
  S.bajaNoun = /Mexico|Monterrey|Merida|Cancun|Tijuana|Chihuahua|Hermosillo|Mazatlan/.test((() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { return ''; } })()) ? 'Abatelenguas' : 'Bajalenguas';
  function applyNouns() {
    const plural = 'palitos de ' + S.noun;
    $$('[data-noun]').forEach((el) => { el.textContent = plural; });
    $('#stick option[value="chupete"]').textContent = `Palito de ${S.noun} (114 × 10 mm)`;
    $('#stick option[value="bajalenguas"]').textContent = `${S.bajaNoun} (150 × 18 mm)`;
  }
  applyNouns();

  $('#file').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
  // Se puede soltar una imagen en cualquier parte de la página.
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
  document.addEventListener('drop', (e) => {
    document.body.classList.remove('dragging');
    if (!hasFiles(e)) return;
    e.preventDefault();
    loadFile(e.dataTransfer.files[0]);
  });
  document.addEventListener('paste', (e) => {
    const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find((i) => i.type.startsWith('image/'));
    if (item) loadFile(item.getAsFile());
  });

  let resizing = false;
  window.addEventListener('resize', () => {
    if (resizing) return;
    resizing = true;
    setTimeout(() => { resizing = false; if (R) render(); }, 100);
  });

  // Para comprobar el estado de la herramienta desde las pruebas.
  window.__PALITOS__ = {
    state: () => S,
    result: () => R,
    exportPNG,
    renderMosaicImage,
    applyCrop,
    getOriginal: () => S.orig,
    getCrop: () => S.crop,
    noun: () => 'palitos de ' + S.noun,
    stickName: () => (S.stick === 'chupete' ? 'palitos de ' + S.noun : S.bajaNoun.toLowerCase()),
    showToast,
  };

  renderCajaChips();
  applyDetail();
  setSource(sample('carita'));
})();
