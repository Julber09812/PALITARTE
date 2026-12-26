/*
 * Vistas 3D del mosaico (script clásico, IIFE):
 *   1. Título (opcional, si existe #view3d): fondo transparente, se mece solo.
 *      La portada actual usa mesa.js en su lugar.
 *   2. Recuadro bajo los ajustes (botón «3D»): sobre su base de cartón, con
 *      sombras, se gira y se acerca.
 * El motor 3D (three.js, guardado en lib/vendor) se carga una sola vez, justo
 * después de que la página ya se ve, mediante import() dinámico y el import map
 * del <head>. Si el navegador no tiene 3D, el título conserva la imagen fija
 * (#hero2d) y el recuadro muestra un aviso.
 */
(function () {
  'use strict';

  let THREE = null, OrbitControls = null, mergeGeometries = null;
  let loading = null;
  const geoCache = new Map();

  // Se comprueba una sola vez y se libera el contexto de prueba
  // (cada contexto sin liberar ocupa uno de los pocos que permite el navegador).
  let webglOk = null;
  function hasWebGL() {
    if (webglOk !== null) return webglOk;
    try {
      const c = document.createElement('canvas');
      const gl = window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'));
      webglOk = !!gl;
      const lose = gl && gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    } catch (_) {
      webglOk = false;
    }
    return webglOk;
  }

  function loadEngine() {
    if (loading) return loading;
    loading = (async () => {
      THREE = await import('three');
      ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
      ({ mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js'));
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }

  // Tramo de un cuadro de largo. st/en: 'none' (continúa), 'cut' (corte recto) o 'round' (punta).
  function segGeom(a, g, t, st, en) {
    const key = [a, g, t, st, en].join('|');
    if (geoCache.has(key)) return geoCache.get(key);
    const y0 = g, y1 = a - g, r = (y1 - y0) / 2, cy = (y0 + y1) / 2;
    const xs = st === 'cut' ? g : 0, xe = en === 'cut' ? a - g : a;
    const cs = g + r, ce = a - g - r;
    const s = new THREE.Shape();
    s.moveTo(st === 'round' ? cs : xs, y0);
    if (en === 'round') s.absarc(ce, cy, r, -Math.PI / 2, Math.PI / 2, false);
    else { s.lineTo(xe, y0); s.lineTo(xe, y1); }
    if (st === 'round') s.absarc(cs, cy, r, Math.PI / 2, Math.PI * 1.5, false);
    else { s.lineTo(xs, y1); s.lineTo(xs, y0); }
    const geo = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 10 });
    geoCache.set(key, geo);
    return geo;
  }

  // Arma el mosaico (un objeto por color) y lo deja centrado en el origen.
  function buildGroup(R, withBoard) {
    const group = new THREE.Group();
    const a = R.ancho, t = R.grosor, g = Math.max(0.25, a * 0.03);
    const horiz = R.orient === 'h';
    const perColor = new Map();
    R.layers.forEach((pieces, k) => {
      const z = k * t;
      for (const p of pieces) {
        for (let i = 0; i < p.len; i++) {
          const st = i === 0 ? (p.rs ? 'round' : 'cut') : 'none';
          const en = i === p.len - 1 ? (p.re ? 'round' : 'cut') : 'none';
          const geo = segGeom(a, g, t, st, en).clone();
          let r, c;
          if (horiz) { r = p.line; c = p.pos + i; geo.translate(c * a, -(r + 1) * a, z); }
          else { r = p.pos + i; c = p.line; geo.rotateZ(-Math.PI / 2); geo.translate(c * a, -r * a, z); }
          const color = p.color >= 0 ? p.color : R.grid[r * R.cols + c];
          if (!perColor.has(color)) perColor.set(color, []);
          perColor.get(color).push(geo);
        }
      }
    });
    for (const [ci, geos] of perColor) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((x) => x.dispose());
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color('rgb(' + R.palette[ci].rgb.join(',') + ')'), roughness: 0.8 });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = mesh.receiveShadow = withBoard;
      group.add(mesh);
    }
    if (withBoard) {
      // Base de cartón del tamaño que indica la herramienta, con un pequeño margen.
      const W = R.usedCols * a, H = R.usedRows * a, m = a * 1.5;
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(W + 2 * m, H + 2 * m, 3),
        new THREE.MeshStandardMaterial({ color: 0xcdb48c, roughness: 1 })
      );
      board.position.set(R.minC * a + W / 2, -(R.minR * a + H / 2), -1.5);
      board.receiveShadow = true;
      group.add(board);
    }
    const bb = new THREE.Box3().setFromObject(group);
    group.position.sub(bb.getCenter(new THREE.Vector3()));
    return group;
  }

  function disposeGroup(group) {
    group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }

  // Un visor 3D. hero = true → el del título; false → el del recuadro grande.
  function makeViewer(box, hero) {
    const v = { builtFor: null, content: null };
    let renderer = null, scene, camera, controls, pivot, key;
    let fitKey = '', lastW = 0, lastH = 0, visible = true, autoplay = hero, idle = null;
    const t0 = performance.now();

    function init() {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      if (!hero) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
      }
      box.appendChild(renderer.domElement);
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(hero ? 30 : 35, 1, 1, 50000);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.enablePan = false;
      controls.enableZoom = !hero; // en el título, la rueda sigue bajando la página
      if (hero) {
        // Si la persona lo gira, se detiene el vaivén; vuelve tras unos segundos quieto.
        controls.addEventListener('start', () => { autoplay = false; clearTimeout(idle); });
        controls.addEventListener('end', () => { clearTimeout(idle); idle = setTimeout(() => { autoplay = true; }, 5000); });
      }
      scene.add(new THREE.HemisphereLight(0xffffff, 0xc9a983, hero ? 1.7 : 1.5));
      key = new THREE.DirectionalLight(0xffffff, hero ? 2.3 : 2.4);
      key.position.set(-1, 1.4, 2.2);
      if (!hero) {
        key.castShadow = true;
        key.shadow.mapSize.set(2048, 2048);
        key.shadow.bias = -0.0004;
      }
      scene.add(key, key.target);
      pivot = new THREE.Group();
      scene.add(pivot);

      if ('IntersectionObserver' in window) {
        new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { rootMargin: '120px' }).observe(box);
      }
      if ('ResizeObserver' in window) new ResizeObserver(resize).observe(box);

      // Solo dibuja mientras está a la vista (ahorra batería).
      renderer.setAnimationLoop((now) => {
        if (!visible || document.hidden || box.offsetParent === null) return;
        if (hero && autoplay) {
          const s = (now - t0) / 1000;
          pivot.rotation.y = Math.sin(s * 0.9) * 0.55;
          pivot.rotation.x = -0.12 + Math.sin(s * 0.6) * 0.06;
        }
        controls.update();
        renderer.render(scene, camera);
      });
    }

    function resize() {
      if (!renderer) return;
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h || (w === lastW && h === lastH)) return; // sin cambios: no tocar la cámara
      lastW = w; lastH = h;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (v.content) fit();
    }

    function fit() {
      const bb = new THREE.Box3().setFromObject(v.content);
      const size = bb.getSize(new THREE.Vector3());
      const fov = (camera.fov * Math.PI) / 180;
      const needH = Math.max(size.y, size.x / camera.aspect);
      const dist = (needH / 2) / Math.tan(fov / 2) * (hero ? 1.12 : 1.3) + size.z;
      const dir = hero ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0.28, -0.5, 1).normalize();
      camera.position.copy(dir.multiplyScalar(dist));
      camera.near = dist / 50;
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.target.set(0, 0, 0);
      if (!hero) {
        const D = Math.max(size.x, size.y);
        controls.minDistance = dist * 0.25;
        controls.maxDistance = dist * 2.5;
        key.position.set(-D * 0.6, D * 0.8, D * 1.1);
        const sc = key.shadow.camera;
        sc.left = sc.bottom = -D * 0.8;
        sc.right = sc.top = D * 0.8;
        sc.near = 1;
        sc.far = D * 4;
        sc.updateProjectionMatrix();
      }
      controls.update();
    }

    function build(R) {
      if (v.content) { pivot.remove(v.content); disposeGroup(v.content); }
      v.content = buildGroup(R, !hero);
      pivot.add(v.content);
      // Reencuadra solo si cambió el tamaño del mosaico: si la persona giró la
      // vista, al cambiar colores o alturas no se le mueve la cámara.
      const k = [R.usedCols, R.usedRows, R.ancho, R.orient].join('x');
      if (k !== fitKey) fit();
      fitKey = k;
    }

    // Devuelve 'ok', 'hidden' (recuadro oculto), 'retry' (aún sin tamaño) o 'none'.
    v.refresh = async function () {
      const R = window.PalitosR;
      if (!R || !R.nPieces) return 'none';
      if (box.offsetParent === null) return 'hidden';
      if (window.innerHeight === 0 || box.clientWidth === 0) return 'retry';
      await loadEngine();
      if (!renderer) init();
      resize();
      if (v.builtFor !== R) { build(R); v.builtFor = R; }
      return 'ok';
    };
    v.state = () => ({ built: !!v.builtFor, meshes: v.content ? v.content.children.length : 0 });
    return v;
  }

  const heroBox = document.getElementById('view3d');
  const detailBox = document.getElementById('detail3d');
  const detailMsg = document.getElementById('detail3dMsg');
  const hero = heroBox ? makeViewer(heroBox, true) : null;
  const detail = detailBox ? makeViewer(detailBox, false) : null;
  let started = false;
  const timers = new Map();

  async function run(v, onDone) {
    if (!v) return;
    let res;
    try {
      res = await v.refresh();
    } catch (e) {
      console.warn('[vista3d] no se pudo mostrar el 3D', e);
      onDone('error');
      return;
    }
    if (res === 'retry') {
      clearTimeout(timers.get(v));
      timers.set(v, setTimeout(() => run(v, onDone), 400));
      return;
    }
    onDone(res);
  }

  function setDetailMsg(text) {
    if (!detailMsg) return;
    detailMsg.textContent = text || '';
    detailMsg.hidden = !text;
  }

  function refreshHero() {
    if (!started || !hero || !hasWebGL()) return; // sin 3D: se queda la imagen fija
    run(hero, (res) => {
      if (res === 'ok') document.documentElement.classList.add('has-3d');
      if (res === 'error') document.documentElement.classList.remove('has-3d');
    });
  }

  function refreshDetail() {
    if (!detail || !detailBox || detailBox.hidden) return;
    if (!hasWebGL()) {
      setDetailMsg('Tu navegador no puede mostrar la vista 3D. El plano y la descarga siguen funcionando.');
      return;
    }
    if (!detail.builtFor) setDetailMsg('Preparando la vista 3D…');
    run(detail, (res) => {
      if (res === 'ok') setDetailMsg('');
      if (res === 'error') setDetailMsg('No se pudo cargar la vista 3D. Revisa tu conexión y vuelve a intentarlo.');
    });
  }

  // El del título empieza después de que la página ya se pintó (primera vista instantánea).
  function start() {
    if (started) return;
    started = true;
    refreshHero();
  }
  if (document.readyState === 'complete') setTimeout(start, 200);
  else window.addEventListener('load', () => setTimeout(start, 200));

  window.addEventListener('palitos:result', () => { refreshHero(); refreshDetail(); });
  window.addEventListener('palitos:detail3d', refreshDetail);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    refreshHero();
    refreshDetail();
  });
  window.__PALITOS3D__ = {
    // Para la mesa de la portada (mesa.js): mismo motor y mismas piezas.
    engine: async () => { await loadEngine(); return THREE; },
    buildGroup,
    state: () => ({
      started, loaded: !!THREE, noWebGL: webglOk === false,
      built: !!(hero && hero.builtFor), meshes: hero ? hero.state().meshes : 0,
      detail: detail ? detail.state() : null,
    }),
  };
})();
