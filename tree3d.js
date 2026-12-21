// A small 3D tree drawn straight with WebGL: no 3D library, and it stops drawing when nothing is moving.
// Every branch of the family has its own leaf colour. Name tags are ordinary buttons laid over the canvas.
const LEAF = [[52, 96, 200], [206, 48, 80], [232, 156, 24], [42, 146, 92], [148, 80, 180], [18, 146, 160]].map(c => c.map(v => v / 255));
const SUN = norm([.45, .85, .5]);

// ---------- little maths ----------
function norm(a) { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rnd = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const bez = (p, t) => { const u = 1 - t; return [0, 1, 2].map(i => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]); };
function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }

// ---------- shaders ----------
const HEAD = `#version 300 es
precision highp float;
uniform mat4 M; uniform vec3 sun; uniform float grow, time, sway, shade;
float up(float t){ return smoothstep(t, t + .3, grow * 1.35); }
vec3 fall(vec3 p){ return shade > 0. ? vec3(p.x - sun.x / sun.y * p.y, .01, p.z - sun.z / sun.y * p.y) : p; }`;
const WOOD = [HEAD + `
in vec3 c, n; in float r, t; out vec3 N, C;
void main(){ N = n; C = c + n * r; gl_Position = M * vec4(fall(c + n * r * up(t)), 1.); }`, HEAD + `
in vec3 N, C; out vec4 o;
void main(){ if (shade > 0.) { o = vec4(0., 0., 0., .1); return; }
  float a = atan(N.z, N.x), grain = .5 + .5 * sin(a * 9. + sin(C.y * 5. + a * 3.) * 1.6);
  float d = max(dot(normalize(N), sun), 0.);
  o = vec4(mix(vec3(.24, .17, .13), vec3(.45, .34, .27), grain * .55 + .2) * (.55 + d * .85), 1.); }`];
const LEAVES = [HEAD + `
in vec3 v, at, rot, tint; in vec3 more; out vec3 N, K;
mat3 ry(float a){ float s = sin(a), c = cos(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 rx(float a){ float s = sin(a), c = cos(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
void main(){
  float w = time * 2.2 + more.y; mat3 R = ry(rot.x + sin(w) * sway * .25) * rx(rot.y + cos(w * 1.3) * sway * .3) * ry(rot.z);
  vec3 p = at + R * (v * more.x * up(more.z)) + vec3(sin(w * .5), 0., cos(w * .6)) * sway * .035;
  N = R * normalize(vec3(v.x * 1.1, .1, 1.)); K = tint; gl_Position = M * vec4(at.y < .06 ? p : fall(p), 1.); }`, HEAD + `
in vec3 N, K; out vec4 o;
void main(){ if (shade > 0.) { o = vec4(0., 0., 0., .055); return; }
  float d = dot(normalize(N), sun);
  o = vec4(K * (.56 + .6 * max(d, 0.) + .44 * max(-d, 0.)), 1.); }`];
const FLOOR = [HEAD + `
in vec2 q; uniform float size; out vec2 P; void main(){ P = q; gl_Position = M * vec4(q.x * size, 0., q.y * size, 1.); }`, HEAD + `
in vec2 P; uniform vec4 col; out vec4 o; void main(){ float a = col.a * (1. - smoothstep(.25, 1., length(P))); o = vec4(col.rgb * a, a); }`];

export function mount(host, onTag) {
  const canvas = host.appendChild(document.createElement('canvas')), tags = host.appendChild(document.createElement('div'));
  canvas.setAttribute('aria-hidden', 'true'); tags.className = 'tags';
  const gl = canvas.getContext('webgl2', {antialias: true, alpha: true, premultipliedAlpha: true});
  if (!gl) { canvas.remove(); tags.remove(); return null; }
  const program = ([v, f]) => {
    const p = gl.createProgram();
    for (const [k, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return {p, u, a: n => gl.getAttribLocation(p, n)};
  };
  const wood = program(WOOD), leaves = program(LEAVES), floor = program(FLOOR);
  const attrs = (prog, buf, stride, list, each = 0) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); let off = 0;
    for (const [n, k] of list) { const l = prog.a(n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(l, each); } off += k; }
  };
  const buffer = (data, use = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), use); return b; };
  const woodBuf = buffer(), woodIdx = gl.createBuffer(), leafBuf = buffer();
  const woodV = gl.createVertexArray(); gl.bindVertexArray(woodV); attrs(wood, woodBuf, 8, [['c', 3], ['n', 3], ['r', 1], ['t', 1]]); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, woodIdx);
  // one leaf: a pointed oval, folded a little along the middle
  const L = [[0, 0, 0], [.27, .3, .09], [0, .42, 0], [-.27, .3, .09], [.22, .66, .07], [-.22, .66, .07], [0, 1, .02]], T = [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 5, 3, 4, 6, 2, 2, 6, 5];
  const leafV = gl.createVertexArray(); gl.bindVertexArray(leafV); attrs(leaves, buffer(T.flatMap(i => [L[i][0], L[i][1], L[i][2]])), 3, [['v', 3]]);
  attrs(leaves, leafBuf, 12, [['at', 3], ['rot', 3], ['tint', 3], ['more', 3]], 1);
  const floorV = gl.createVertexArray(); gl.bindVertexArray(floorV); attrs(floor, buffer([-1, -1, 1, -1, -1, 1, 1, 1]), 2, [['q', 2]]);

  let nodes = [], whole = true, nIdx = 0, nLeaf = 0, size = 5, high = 6, wide = 4;

  // ---------- growing the tree from the family ----------
  function build(first) {
    const V = [], I = [], F = [], r = rnd(7); nodes = [];
    const tube = (p, r0, r1, t0, t1, seg = 12, ring = 8) => {
      let base = V.length / 8, side = null;
      for (let i = 0; i <= seg; i++) {
        const t = i / seg, c = bez(p, t), d = norm(add(bez(p, Math.min(1, t + .02)), bez(p, Math.max(0, t - .02)), -1));
        side = norm(side ? add(side, d, -dot(side, d)) : cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])); const other = cross(d, side);
        for (let k = 0; k <= ring; k++) { const a = k / ring * Math.PI * 2, n = add(side.map(v => v * Math.cos(a)), other, Math.sin(a)); V.push(...c, ...n, r0 + (r1 - r0) * t, t0 + (t1 - t0) * t); }
      }
      for (let i = 0; i < seg; i++) for (let k = 0; k < ring; k++) { const a = base + i * (ring + 1) + k, b = a + ring + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    };
    const leaf = (at, s, tint, t, lie) => F.push(...at, r() * 6.28, lie ? 1.5 : .5 + r() * 1.9, r() * 6.28, ...tint, s, r() * 6.28, t);
    const clump = (at, n, R, tint, t) => {
      for (let i = 0; i < n; i++) {
        const d = norm([r() - .5, r() - .42, r() - .5]), k = R * (.35 + .65 * Math.sqrt(r())), p = add(at, [d[0] * k * 1.15, d[1] * k * .85, d[2] * k * 1.15]);
        const lit = (.66 + .34 * (k / R)) * (.86 + .16 * d[1]) * (.84 + r() * .32), warm = r() * .1;
        leaf(p, .2 + r() * .14, tint.map((v, j) => Math.min(1, v * lit + (j < 2 ? warm : 0))), t);
      }
    };
    if (first) {
      const kids = p => p.children || [], ends = p => kids(p).reduce((n, c) => n + ends(c), 0) || 1, deep = p => 1 + Math.max(0, ...kids(p).map(deep));
      const all = ends(first), D = Math.max(1, deep(first) - 1), last = .35 + .4;
      const roomy = Math.max(1, all * 1.1 / 6.28 / (D > 1 ? 4.2 : 2.3)), tall = roomy ** .8, stem = 2.2 * tall ** .7, thick = tall ** .6;
      const ring = d => (D > 1 ? [2, 4.2, 5.8][d - 1] || 5.8 + (d - 3) * 1.4 : 2.3) * roomy;   // how far out each generation sits
      const total = p => kids(p).reduce((n, c) => n + total(c), 1), thin = Math.min(1, 45 / total(first)); let turn = 0; high = stem; wide = 1.6; const share = c => ends(c) + 1.2, shares = kids(first).reduce((n, c) => n + share(c), 0);
      const top = [0, stem, 0]; tube([[0, -.05, 0], [.1, stem * .4, .04], [-.08, stem * .7, 0], top], .36 * thick, .23 * thick, 0, .2, 16, 12);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + r() * .4, l = (.75 + r() * .45) * thick, c = Math.cos(a), s = Math.sin(a); tube([[c * .12, .5, s * .12], [c * .32, .12, s * .32], [c * l * .7, .05, s * l * .7], [c * l, -.05, s * l]], .17, .03, 0, .05, 8, 7); }
      nodes.push({p: first, parent: null, at: [0, stem * .42, 0], a: null, c: null});
      const grow = (p, parent, from, a0, a1, d, hue, dir) => {
        const a = (a0 + a1) / 2, end = !kids(p).length, lift = end && (d > 1 || D === 1) ? turn++ % (all > 12 ? 3 : 2) : 0, rad = ring(d) * [1, .76, .52][lift], y = stem + ((d === 1 ? D > 1 ? .75 : 1.3 : .75 + (d - 1) * 1.45) + [0, 1.55, 2.7][lift]) * tall + (r() - .5) * .25;
        const at = [Math.cos(a) * rad, y, Math.sin(a) * rad], go = [Math.cos(a), 0, Math.sin(a)], len = Math.hypot(...add(at, from, -1)), r0 = (d === 1 ? .19 : .1 / (d - 1) ** .5) * thick, t0 = .2 + (d - 1) / D * last, t1 = .2 + d / D * last;
        const b1 = add(from, dir || [go[0] * .3, 1, go[2] * .3], len * .38), b2 = add(add(at, go, -len * .3), [0, 1, 0], lift ? -len * .28 : -.05);
        tube([from, b1, b2, at], r0, r0 * .5, t0, t1, 14, 8);
        for (let i = 0; i < (end ? 5 : 3); i++) { const q = norm([go[0] * .5 + r() - .5, .2 + r() * .7, go[2] * .5 + r() - .5]), e = add(at, q, .4 + r() * .25); tube([at, add(at, q, .15), add(e, [0, .08, 0]), e], r0 * .32, .008, t1, t1 + .05, 4, 5); }
        clump(add(at, [0, .12, 0]), Math.round((end ? 200 : 36) * thin), (end ? .68 : .34) * thick, LEAF[hue], t1 - .05);
        nodes.push({p, parent, d, at: add(at, [0, end ? .15 : -.12, 0]), a, c: hue}); high = Math.max(high, y + .7); wide = Math.max(wide, rad + .75);
        const gap = (a1 - a0) * (d === 1 ? .13 : .06); let k = a0 + gap; for (const c of kids(p)) { const w = (a1 - a0 - gap * 2) * ends(c) / ends(p); grow(c, p, at, k, k + w, d + 1, hue, add(go, [0, .5, 0])); k += w; }
      };
      let k = -Math.PI / 2; kids(first).forEach((c, i) => { const w = Math.PI * 2 * share(c) / shares; grow(c, first, [0, stem - .05 - (i % 3) * .14, 0], k, k + w, 1, i % LEAF.length, null); k += w; });
      const n = kids(first).length; if (n) for (let i = 0; i < 70; i++) { const a = r() * 6.28, d = .8 + Math.sqrt(r()) * wide * 1.05; leaf([Math.cos(a) * d, .03, Math.sin(a) * d], .16 + r() * .1, LEAF[i % n % LEAF.length].map(v => v * .85), .75, true); }
    }
    size = wide * 1.9; nIdx = I.length; nLeaf = F.length / 12;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, woodBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
    gl.bindVertexArray(woodV); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(I), gl.STATIC_DRAW); gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, leafBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(F), gl.STATIC_DRAW);
  }

  // ---------- camera ----------
  const calm = matchMedia('(prefers-reduced-motion:reduce)'), dark = matchMedia('(prefers-color-scheme:dark)');
  const cam = {a: 1.1, e: .27, z: 1, y: 0}, to = {a: 1.1, e: .27, z: 1, y: 0};
  const FULL = Math.min(2, devicePixelRatio || 1);
  let W = 1, H = 1, on = false, last = 0, born = 0, grown = 0, wind = 0, spin = 0, held = false, hits = null, chosen = null, sharp = Math.min(2, devicePixelRatio || 1), crisp = false, slow = 16, ticks = 0, gliding = false, eye = [0, 0, 1], M = null;
  const kick = () => { if (!on) { on = true; ticks = 0; last = performance.now(); requestAnimationFrame(frame); } };
  function fitSize() {
    W = host.clientWidth; H = host.clientHeight; if (!W || !H) return;
    resize(); if (nodes.length && nodes[0].tag) measure(); kick();
  }
  const resize = () => { canvas.width = W * sharp; canvas.height = H * sharp; };
  function frame(now) {
    const gone = now - last, dt = Math.min(.4, gone / 1000); last = now;
    slow = slow * .8 + gone * .2; if (++ticks > 6 && slow > 45 && sharp > .5) { sharp = Math.max(.5, sharp * .7); ticks = 0; slow = 16; resize(); }      // struggling? draw fewer pixels while moving
    if (!host.isConnected || host.hidden) { on = false; return; }
    if (crisp) { crisp = false; resize(); }
    if (!born) born = now; grown = calm.matches ? 1 : Math.min(1, (now - born) / 1700);
    if (!held) { to.a += spin * dt; spin *= Math.exp(-dt * 3); }
    const k = calm.matches ? 1 : 1 - Math.exp(-dt * (held ? 22 : 6)); let far = 0;
    for (const q of ['a', 'e', 'z', 'y']) { const d = to[q] - cam[q]; cam[q] += d * k; far += Math.abs(d); }
    wind = calm.matches ? 0 : held || far > .02 || grown < 1 ? Math.min(1, wind + dt * 3) : wind * Math.exp(-dt * 1.6);
    gliding = false; paint(now / 1000); place();
    if (grown < 1 || held || far > .0008 || Math.abs(spin) > .01 || wind > .02 || gliding) return requestAnimationFrame(frame);
    on = false; if (sharp < FULL) { canvas.width = W * FULL; canvas.height = H * FULL; crisp = true; paint(now / 1000); }      // at rest the picture is always at full sharpness
  }
  function paint(time) {
    const f = 1 / Math.tan(.32), asp = W / H, mid = high * .5 + cam.y, dist = Math.max(high * .56 * f + wide * .3, wide * Math.hypot(f / asp * (asp < 1 && whole && nodes.length > 14 ? .8 : 1.02), 1)) * cam.z;
    const ce = Math.cos(cam.e), back = [Math.cos(cam.a) * ce, Math.sin(cam.e), Math.sin(cam.a) * ce]; eye = add([0, mid, 0], back, dist);
    const x = norm(cross([0, 1, 0], back)), y = cross(back, x), n = .1, z = dist + size * 3;
    const view = new Float32Array([x[0], y[0], back[0], 0, x[1], y[1], back[1], 0, x[2], y[2], back[2], 0, -dot(x, eye), -dot(y, eye), -dot(back, eye), 1]);
    M = mul(new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]), view);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const use = (q, shade) => { gl.useProgram(q.p); const u = q.u; gl.uniformMatrix4fv(u.M, false, M); u.sun && gl.uniform3fv(u.sun, SUN); u.grow && gl.uniform1f(u.grow, grown); u.time && gl.uniform1f(u.time, time); u.sway && gl.uniform1f(u.sway, wind); u.shade && gl.uniform1f(u.shade, shade); };
    const drawWood = s => { use(wood, s); gl.bindVertexArray(woodV); gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_INT, 0); }, drawLeaves = s => { use(leaves, s); gl.bindVertexArray(leafV); gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, nLeaf); };
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    use(floor, 0); gl.uniform1f(floor.u.size, size); gl.uniform4fv(floor.u.col, dark.matches ? [.16, .27, .3, .9] : [.79, .86, .87, .95]); gl.bindVertexArray(floorV); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (nIdx) { drawWood(1); drawLeaves(1); }
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); if (nIdx) { drawWood(0); drawLeaves(0); }
  }

  // ---------- name tags: nearest first, and any that would overlap wait until you turn the tree ----------
  const SPOTS = []; for (let a = -168; a <= 168; a += 14) for (let b = -200; b <= 200; b += 5) SPOTS.push([a, b]); const cost = ([a, b]) => Math.hypot(a, b > 0 ? b * 2.5 : b); SPOTS.sort((p, q) => cost(p) - cost(q));
  const leads = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), brief = () => W < 600 && whole && nodes.length > 14;
  function measure() { tags.classList.toggle('brief', brief()); for (const n of nodes) { n.tw = n.tag.offsetWidth; n.th = n.tag.offsetHeight; } }
  function place() {
    const put = [], few = W < 600 && nodes.length > (whole ? 14 : 7) && cam.z > .75 && !hits, small = !whole || nodes.length < 15; let lines = '';
    for (const n of nodes) {
      const [x, y, z] = n.at, w = M[3] * x + M[7] * y + M[11] * z + M[15]; n.w = w;
      n.x = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) / 2 * W; n.y = (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) / 2 * H;
      n.rank = (hits && hits.has(n.p) || n.p === chosen ? -100 : 0) + (n.parent ? n.d === 1 ? -20 : 0 : -50) + w;
    }
    const front = Math.hypot(...eye) || 1;
    for (const n of [...nodes].sort((a, b) => a.rank - b.rank)) {
      const gap = W < 600 ? 2 : 5, hw = n.tw / 2 + gap, hh = n.th / 2 + gap, free = (x, y) => !put.some(o => Math.abs(o.x - x) < o.hw + hw && Math.abs(o.y - y) < o.hh + hh);
      let x = n.x, y = n.y;
      if (n.parent && (n.d === 1 || small) && !hits) {      // the trunk's own children, and everyone in a small branch, always get a place: the nearest free spot, on screen
        const cx = Math.min(W - hw - 1, Math.max(hw + 1, x)), cy = Math.min(H - hh - 1, Math.max(hh + 1, y)), s = SPOTS.find(([a, b]) => cx + a > hw && cx + a < W - hw && cy + b > hh && cy + b < H - hh && free(cx + a, cy + b)) || [0, 0];
        x = cx + s[0]; y = cy + s[1];
      }
      let show = grown > .75 && w0(n) && !(few && n.d > 1) && x > hw && x < W - hw && y > hh && y < H - hh && (!hits || hits.has(n.p)); if (n.p === chosen && grown > .75) show = true;
      if (show && !free(x, y)) show = false;
      if (show) put.push({x, y, hw, hh});
      const ox = x - n.x, oy = y - n.y, k = calm.matches || !n.tag.classList.contains('on') ? 1 : .22; n.ox = (n.ox || 0) + (ox - (n.ox || 0)) * k; n.oy = (n.oy || 0) + (oy - (n.oy || 0)) * k; if (Math.abs(ox - n.ox) + Math.abs(oy - n.oy) > .6) gliding = true;
      n.tag.style.transform = `translate(${(n.x + n.ox).toFixed(1)}px,${(n.y + n.oy).toFixed(1)}px) translate(-50%,-50%)`; n.tag.classList.toggle('on', show);
      n.tag.style.zIndex = 1000 - Math.round(n.w * 10);
      if (show && n.parent && Math.hypot(n.ox, n.oy) > 14) { const c = `var(--t${n.c + 1})`; lines += `<path d="M${n.x.toFixed(1)} ${n.y.toFixed(1)}L${(n.x + n.ox).toFixed(1)} ${(n.y + n.oy).toFixed(1)}" style="stroke:${c}"/><circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="4" style="fill:${c}"/>`; }
    }
    leads.innerHTML = lines;
    function w0(n) { return n.w < front + wide * .45 || !n.parent || n.d === 1 || hits || !whole || nodes.length < 15; }     // tags on the far side stay out of the way
  }
  function lookAt(p, close) {
    const n = nodes.find(q => q.p === p); if (!n) return;
    chosen = p; spin = 0; if (n.a != null) to.a = cam.a + Math.atan2(Math.sin(n.a - cam.a), Math.cos(n.a - cam.a));
    if (close) { to.z = n.parent ? .62 : 1; to.y = n.parent ? (n.at[1] - high * .5) * .75 : 0; } kick();
  }

  // ---------- turning and zooming ----------
  const pts = new Map(); let gap = 0, moved = 0;
  const zoom = f => { to.z = Math.min(1.7, Math.max(.3, to.z * f)); if (to.z > .95) to.y = 0; kick(); };
  host.addEventListener('pointerdown', e => { if (e.target.closest('.tag')) return; canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); held = true; spin = 0; moved = 0; host.classList.add('held'); kick(); });
  host.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (pts.size === 1) { to.a += dx * .007; to.e = Math.min(1.25, Math.max(.02, to.e + dy * .005)); spin = dx * .28; moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) chosen = null; }
    else { const [a, b] = [...pts.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(gap / g); gap = g; } kick();
  });
  const up = e => { pts.delete(e.pointerId); gap = 0; if (!pts.size) { held = false; if (Math.abs(spin) < .3) spin = 0; host.classList.remove('held'); if (moved <= 6) { chosen = null; } kick(); } };
  host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  host.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .0012)); }, {passive: false});
  host.addEventListener('dblclick', e => { if (!e.target.closest('.tag')) { to.z = 1; to.y = 0; to.e = .27; kick(); } });
  host.addEventListener('keydown', e => {
    const s = {ArrowLeft: () => to.a += .35, ArrowRight: () => to.a -= .35, ArrowUp: () => to.e = Math.min(1.25, to.e + .15), ArrowDown: () => to.e = Math.max(.02, to.e - .15), '+': () => zoom(.85), '=': () => zoom(.85), '-': () => zoom(1.18)}[e.key];
    if (s) { e.preventDefault(); chosen = null; s(); kick(); }
  });
  canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => location.reload());
  dark.addEventListener('change', kick); new ResizeObserver(fitSize).observe(host);

  return {
    update(first, tagFor, fresh, all) {
      whole = all; build(first); if (fresh) { born = 0; chosen = null; spin = 0; to.z = 1; to.y = 0; to.e = .27; cam.z = 1.25; }          // a different branch grows in from the trunk
      chosen = nodes.some(n => n.p === chosen) ? chosen : null;
      tags.replaceChildren(leads, ...nodes.map(n => { n.tag = tagFor(n.p, n.parent); n.tag.classList.add('tag'); if (n.c != null) n.tag.style.setProperty('--c', `var(--t${n.c + 1})`);
        n.tag.addEventListener('focus', () => { if (n.tag.matches(':focus-visible') && !n.tag.classList.contains('on')) lookAt(n.p); }); return n.tag; }));
      measure(); kick();
    },
    lookAt, zoom,
    find(set) { hits = set; if (set && set.size) lookAt([...set][0]); else chosen = null; kick(); },
    idle: () => !on,
  };
}
