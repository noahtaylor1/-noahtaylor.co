/* ====================================================================
   sole/geom.js -- geometry core for the sole editor.

   Everything in here is plain data: a mesh is { pos:[x,y,z,...],
   idx:[a,b,c,...] } and a field is one number per vertex.  Nothing
   here touches three.js except the
   one call to ShapeUtils for ear clipping, so the whole pipeline can
   be reasoned about (and tested) without a scene.
   ==================================================================== */
(function (root) {
"use strict";

var S = {};
root.SOLE = S;

/* ------------------------------------------------------------------ */
/* small math                                                          */
/* ------------------------------------------------------------------ */
var clamp = S.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
var lerp  = S.lerp  = function (a, b, t) { return a + (b - a) * t; };
var fract = S.fract = function (v) { return v - Math.floor(v); };

var smoothstep = S.smoothstep = function (e0, e1, x) {
  if (e1 === e0) return x < e0 ? 0 : 1;
  var t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/* A cheap, stable value noise.  Deterministic across reloads, which
   matters: a topographic tread has to come back the same way after an
   export or the second print will not match the first. */
function hash2(x, y) {
  var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}
var vnoise = S.vnoise = function (x, y) {
  var ix = Math.floor(x), iy = Math.floor(y);
  var fx = x - ix, fy = y - iy;
  var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  var a = hash2(ix, iy), b = hash2(ix + 1, iy);
  var c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
};
var fbm = S.fbm = function (x, y, oct) {
  var v = 0, amp = 0.5, tot = 0;
  for (var i = 0; i < (oct || 4); i++) {
    v += amp * vnoise(x, y); tot += amp;
    x *= 2.03; y *= 2.03; amp *= 0.5;
  }
  return v / tot;
};

/* ------------------------------------------------------------------ */
/* 1 - where the sole ends: distance up the surface                    */
/* ------------------------------------------------------------------ */
/*  The sole is not drawn, it is grown.  Every vertex on the underside
    of the shoe starts at zero and the distance is pushed outwards
    along the edges of the mesh, so each vertex ends up knowing how
    far it is from the bottom measured ALONG the surface.  Cut that
    field at a constant and the bite line sits the same distance up
    the shoe everywhere -- around the waist, over the toe, round the
    heel -- which is what "uniformly" has to mean here.

    A height cut cannot do that.  Offsetting z by a fixed amount
    creeps a long way up a shallow flank and barely at all up a steep
    one, so the sole would climb the waist and lose the toe; it is
    the same reason an offset curve is not an offset surface.

    Distance over the edge graph slightly overstates true geodesic
    distance -- a path can only turn at vertices -- so the mesh is
    refined before this runs, which brings the two together.      */

/*  Which vertices are the bottom.  Facing downwards is necessary but
    not sufficient: on this buck a third of the mesh faces down, and
    a good part of that is the roll of the ankle opening, eighty
    millimetres up in the air.  Seeded from there the bite line came
    out round the collar as well as round the sole.

    So the downward-facing vertices are flooded over the mesh and
    only the patch holding the lowest point of the shoe is kept.
    The bottom of a shoe is one connected sheet; anything else that
    happens to face down is somewhere else entirely.              */
S.underside = function (m, cosLimit) {
  var n = S.normals(m), lim = cosLimit === undefined ? -0.35 : cosLimit;
  var cnt = m.pos.length / 3, i;
  var down = new Uint8Array(cnt);
  for (i = 0; i < cnt; i++) down[i] = n[i * 3 + 2] < lim ? 1 : 0;

  var lowest = -1, lowZ = Infinity;
  for (i = 0; i < cnt; i++) if (down[i] && m.pos[i * 3 + 2] < lowZ) { lowZ = m.pos[i * 3 + 2]; lowest = i; }
  if (lowest < 0) return down;

  var adj = new Map();
  function link(a, b) {
    if (!down[a] || !down[b]) return;
    var l = adj.get(a); if (!l) { l = []; adj.set(a, l); } l.push(b);
  }
  for (i = 0; i < m.idx.length; i += 3) {
    var A = m.idx[i], B = m.idx[i + 1], C = m.idx[i + 2];
    link(A, B); link(B, A); link(B, C); link(C, B); link(C, A); link(A, C);
  }
  var keep = new Uint8Array(cnt), stack = [lowest];
  keep[lowest] = 1;
  while (stack.length) {
    var v = stack.pop(), nb = adj.get(v);
    if (!nb) continue;
    for (i = 0; i < nb.length; i++) if (!keep[nb[i]]) { keep[nb[i]] = 1; stack.push(nb[i]); }
  }
  return keep;
};

S.surfaceDistance = function (m, seed) {
  var n = m.pos.length / 3, pos = m.pos, i;
  /* adjacency, as one flat array with a start index per vertex */
  var deg = new Int32Array(n + 1);
  for (i = 0; i < m.idx.length; i += 3) {
    deg[m.idx[i]] += 2; deg[m.idx[i + 1]] += 2; deg[m.idx[i + 2]] += 2;
  }
  var start = new Int32Array(n + 1), acc = 0;
  for (i = 0; i < n; i++) { start[i] = acc; acc += deg[i]; }
  start[n] = acc;
  var fill = start.slice(), nb = new Int32Array(acc);
  function link(a, b) { nb[fill[a]++] = b; }
  for (i = 0; i < m.idx.length; i += 3) {
    var A = m.idx[i], B = m.idx[i + 1], C = m.idx[i + 2];
    link(A, B); link(A, C); link(B, A); link(B, C); link(C, A); link(C, B);
  }

  var dist = new Float64Array(n).fill(Infinity);
  /* binary heap of (dist, vertex) */
  var hd = new Float64Array(n * 4), hv = new Int32Array(n * 4), hn = 0;
  function push(d, v) {
    if (hn >= hv.length) return;
    var k = hn++; hd[k] = d; hv[k] = v;
    while (k > 0) {
      var par = (k - 1) >> 1;
      if (hd[par] <= hd[k]) break;
      var td = hd[par]; hd[par] = hd[k]; hd[k] = td;
      var tv = hv[par]; hv[par] = hv[k]; hv[k] = tv;
      k = par;
    }
  }
  function pop() {
    var top = hv[0], td = hd[0];
    hn--;
    if (hn > 0) {
      hd[0] = hd[hn]; hv[0] = hv[hn];
      var k = 0;
      for (;;) {
        var l = k * 2 + 1, r = l + 1, sm = k;
        if (l < hn && hd[l] < hd[sm]) sm = l;
        if (r < hn && hd[r] < hd[sm]) sm = r;
        if (sm === k) break;
        var d2 = hd[sm]; hd[sm] = hd[k]; hd[k] = d2;
        var v2 = hv[sm]; hv[sm] = hv[k]; hv[k] = v2;
        k = sm;
      }
    }
    return [td, top];
  }
  for (i = 0; i < n; i++) if (seed[i]) { dist[i] = 0; push(0, i); }
  if (!hn) return dist;                       // nothing faces down
  while (hn > 0) {
    var e = pop(), d = e[0], v = e[1];
    if (d > dist[v]) continue;
    for (var k2 = start[v]; k2 < start[v + 1]; k2++) {
      var w = nb[k2];
      var dx = pos[w * 3] - pos[v * 3], dy = pos[w * 3 + 1] - pos[v * 3 + 1], dz = pos[w * 3 + 2] - pos[v * 3 + 2];
      var nd = d + Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (nd < dist[w]) { dist[w] = nd; push(nd, w); }
    }
  }
  /* anything the flood never reached is as far away as it gets */
  var mx = 0;
  for (i = 0; i < n; i++) if (isFinite(dist[i]) && dist[i] > mx) mx = dist[i];
  for (i = 0; i < n; i++) if (!isFinite(dist[i])) dist[i] = mx * 2;
  return dist;
};

/*  A few passes of averaging over the mesh.  The raw distance field
    wobbles by a few tenths of a millimetre where triangles are
    uneven, and at the wrap level that wobble throws off little
    islands -- two five-point loops near the toe on the first run,
    each about two millimetres across.  They were capped and harmless
    but they are not something anyone drew, and the bite line is the
    one edge on the sole that gets looked at.                     */
S.smoothField = function (m, vals, iters, w) {
  var n = vals.length, i, it;
  var out = Float64Array.from(vals), acc = new Float64Array(n), cnt = new Int32Array(n);
  for (it = 0; it < (iters || 6); it++) {
    acc.fill(0); cnt.fill(0);
    for (i = 0; i < m.idx.length; i += 3) {
      var A = m.idx[i], B = m.idx[i + 1], C = m.idx[i + 2];
      acc[A] += out[B] + out[C]; cnt[A] += 2;
      acc[B] += out[C] + out[A]; cnt[B] += 2;
      acc[C] += out[A] + out[B]; cnt[C] += 2;
    }
    var k = w === undefined ? 0.6 : w;
    for (i = 0; i < n; i++) if (cnt[i]) out[i] = out[i] * (1 - k) + (acc[i] / cnt[i]) * k;
  }
  return out;
};

/*  The cap needs a surface, and the only thing that knows where that
    surface should be is the cut itself.  So the loop is burnt into a
    coarse grid in plan and the inside is relaxed to a smooth sheet
    that meets it -- a Laplace fill, the same trick as patching a
    hole.  The result reads as a height field and everything
    downstream, capping and the tread blend both, can ask it for a
    height at a point the way they asked the old patch.           */
S.LoopField = function (pts, loops, box, nu, nv) {
  if (!nu) {
    /* about a millimetre and a half a cell, which is finer than the
       mesh the cut lands on, so the grid is never the limit */
    var cell = 1.5;
    nu = clamp(Math.round((box.x1 - box.x0) / cell), 48, 260);
    nv = clamp(Math.round((box.y1 - box.y0) / cell), 32, 260);
  }
  nv = nv || 64;
  var W = nu + 1, H = nv + 1, N = W * H, i, j;
  var val = new Float64Array(N), cnt = new Float64Array(N), fixed = new Uint8Array(N);
  var sx = nu / ((box.x1 - box.x0) || 1), sy = nv / ((box.y1 - box.y0) || 1);
  function drop(x, y, z) {
    var a = Math.round((x - box.x0) * sx), b = Math.round((y - box.y0) * sy);
    if (a < 0 || b < 0 || a > nu || b > nv) return;
    var k = b * W + a; val[k] += z; cnt[k]++;
  }
  var sum = 0, m = 0;
  for (var li = 0; li < loops.length; li++) {
    var lp = loops[li];
    for (i = 0; i < lp.length; i++) {
      var p = lp[i] * 3, q = lp[(i + 1) % lp.length] * 3;
      drop(pts[p], pts[p + 1], pts[p + 2]);
      sum += pts[p + 2]; m++;
      /* walk the segment so the ring of known cells has no gaps for
         the relaxation to leak through */
      var steps = Math.ceil(Math.max(Math.abs(pts[q] - pts[p]) * sx,
                                     Math.abs(pts[q + 1] - pts[p + 1]) * sy));
      for (var t = 1; t < steps; t++) {
        var f = t / steps;
        drop(pts[p] + (pts[q] - pts[p]) * f,
             pts[p + 1] + (pts[q + 1] - pts[p + 1]) * f,
             pts[p + 2] + (pts[q + 2] - pts[p + 2]) * f);
      }
    }
  }
  var mean = m ? sum / m : 0;
  for (i = 0; i < N; i++) {
    if (cnt[i]) { val[i] /= cnt[i]; fixed[i] = 1; } else val[i] = mean;
  }
  /*  Relaxed in place and over-shot: plain averaging crawls, and on a
      grid this wide it would still be visibly lumpy after a few
      hundred sweeps.  Over-relaxation at 1.85 gets there in a
      fraction of the passes, which is what lets the grid be fine
      enough that the cut line does not pick up the cells.       */
  var iters = Math.max(300, (nu + nv) * 3), om = 1.85;
  for (var it = 0; it < iters; it++) {
    for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
      var k = j * W + i;
      if (fixed[k]) continue;
      var l = i > 0 ? val[k - 1] : val[k + 1];
      var r = i < nu ? val[k + 1] : val[k - 1];
      var d = j > 0 ? val[k - W] : val[k + W];
      var u = j < nv ? val[k + W] : val[k - W];
      val[k] += om * ((l + r + d + u) * 0.25 - val[k]);
    }
  }
  return {
    x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1, grid: val, nu: nu, nv: nv,
    at: function (x, y) {
      var a = clamp((x - this.x0) * sx, 0, nu), b = clamp((y - this.y0) * sy, 0, nv);
      var i0 = Math.floor(a), j0 = Math.floor(b);
      var i1 = Math.min(i0 + 1, nu), j1 = Math.min(j0 + 1, nv);
      var fa = a - i0, fb = b - j0, g = this.grid;
      var v0 = g[j0 * W + i0] * (1 - fa) + g[j0 * W + i1] * fa;
      var v1 = g[j1 * W + i0] * (1 - fa) + g[j1 * W + i1] * fa;
      return v0 * (1 - fb) + v1 * fb;
    }
  };
};

/*  The bite line on its own, without splitting anything -- walked
    straight off the triangles, but threaded into ordered rings
    rather than left as loose segments, because the next thing that
    happens to it is a curve fit and a fit needs to know the order
    the points come in.                                           */
S.isoLoops = function (m, vals, level) {
  var pts = [], map = new Map(), segs = [], i;
  function g(i) { var v = vals[i] - level; return v === 0 ? 1e-9 : v; }
  function cut(a, b) {
    var key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    var hit = map.get(key);
    if (hit !== undefined) return hit;
    var lo = a < b ? a : b, hi = a < b ? b : a;
    var t = g(lo) / (g(lo) - g(hi));
    hit = pts.length / 3;
    pts.push(lerp(m.pos[lo * 3], m.pos[hi * 3], t),
             lerp(m.pos[lo * 3 + 1], m.pos[hi * 3 + 1], t),
             lerp(m.pos[lo * 3 + 2], m.pos[hi * 3 + 2], t));
    map.set(key, hit);
    return hit;
  }
  for (i = 0; i < m.idx.length; i += 3) {
    var A = m.idx[i], B = m.idx[i + 1], C = m.idx[i + 2];
    var pa = g(A) > 0, pb = g(B) > 0, pc = g(C) > 0;
    var cnt = (pa ? 1 : 0) + (pb ? 1 : 0) + (pc ? 1 : 0);
    if (cnt === 0 || cnt === 3) continue;
    var P, Q, R;
    if (cnt === 1) { if (pa) { P = A; Q = B; R = C; } else if (pb) { P = B; Q = C; R = A; } else { P = C; Q = A; R = B; } }
    else          { if (!pa) { P = A; Q = B; R = C; } else if (!pb) { P = B; Q = C; R = A; } else { P = C; Q = A; R = B; } }
    segs.push(cut(P, Q), cut(R, P));
  }
  return { pts: pts, loops: S.loops(segs, pts) };
};

/*  Fairing the bite line.
    ----------------------
    A line walked off a mesh is a zigzag: it can only turn where a
    triangle edge lets it, and the field it follows carries the
    mesh's own noise, so at full size it reads as a shaky pencil
    line rather than the clean sweep a sole has.  No amount of
    smoothing the field fixes that, because the jaggedness is the
    mesh showing through.

    So the walked line is not used as the cut.  It is used as data:
    resampled evenly by arc length and least-squares fitted with a
    closed degree-3 B-spline on a few dozen control points -- the
    same curve a control-point curve in Rhino is.  Fewer control
    points, fairer line: the fit cannot represent the wobble, so the
    wobble goes, while the sweep the shoe actually has survives.

    A whisper of first-difference damping is added to the normal
    equations.  It costs nothing where the samples are dense and
    keeps the fit from wandering where they thin out.           */
S.fairLoop = function (pts, loop, nCtrl, nOut) {
  var i, k, q, r, n = loop.length;
  if (n < 12) return null;
  nCtrl = Math.max(8, Math.min(nCtrl | 0, Math.floor(n / 2)));
  nOut = nOut || Math.max(360, nCtrl * 10);

  /* 1 - walk the ring and resample it evenly, so a stretch with
         small triangles does not get a louder vote than its length */
  var acc = new Float64Array(n + 1);
  for (i = 0; i < n; i++) {
    var a = loop[i] * 3, b = loop[(i + 1) % n] * 3;
    acc[i + 1] = acc[i] + Math.hypot(pts[b] - pts[a], pts[b + 1] - pts[a + 1], pts[b + 2] - pts[a + 2]);
  }
  var total = acc[n];
  if (!(total > 0)) return null;
  var M = Math.max(nCtrl * 6, 480);
  var S3 = new Float64Array(M * 3), seg = 0;
  for (k = 0; k < M; k++) {
    var want = total * k / M;
    while (seg < n - 1 && acc[seg + 1] < want) seg++;
    var t = (want - acc[seg]) / ((acc[seg + 1] - acc[seg]) || 1);
    var a2 = loop[seg] * 3, b2 = loop[(seg + 1) % n] * 3;
    S3[k * 3]     = lerp(pts[a2],     pts[b2],     t);
    S3[k * 3 + 1] = lerp(pts[a2 + 1], pts[b2 + 1], t);
    S3[k * 3 + 2] = lerp(pts[a2 + 2], pts[b2 + 2], t);
  }

  /* 2 - normal equations.  Each sample touches four control points,
         so the matrix is a narrow cyclic band dressed as a dense
         one; at this size that is cheaper than being clever. */
  var A = new Float64Array(nCtrl * nCtrl);
  var rhs = new Float64Array(nCtrl * 3);
  var w = new Float64Array(4), id = new Int32Array(4);
  for (k = 0; k < M; k++) {
    var tt = nCtrl * k / M, i0 = Math.floor(tt), u = tt - i0;
    var u2 = u * u, u3 = u2 * u;
    w[0] = (1 - 3 * u + 3 * u2 - u3) / 6;
    w[1] = (4 - 6 * u2 + 3 * u3) / 6;
    w[2] = (1 + 3 * u + 3 * u2 - 3 * u3) / 6;
    w[3] = u3 / 6;
    for (q = 0; q < 4; q++) id[q] = (i0 - 1 + q + nCtrl * 2) % nCtrl;
    for (q = 0; q < 4; q++) {
      rhs[id[q] * 3]     += w[q] * S3[k * 3];
      rhs[id[q] * 3 + 1] += w[q] * S3[k * 3 + 1];
      rhs[id[q] * 3 + 2] += w[q] * S3[k * 3 + 2];
      for (r = 0; r < 4; r++) A[id[q] * nCtrl + id[r]] += w[q] * w[r];
    }
  }
  var lam = 1e-3 * M / nCtrl;
  for (i = 0; i < nCtrl; i++) {
    var im = (i - 1 + nCtrl) % nCtrl, ip = (i + 1) % nCtrl;
    A[i * nCtrl + i] += 2 * lam; A[i * nCtrl + im] -= lam; A[i * nCtrl + ip] -= lam;
  }

  /* 3 - solve, three right hand sides at once */
  var C = solve3(A, rhs, nCtrl);
  if (!C) return null;

  /* 4 - and read the curve back off at a resolution fine enough
         that nothing downstream can tell it is sampled */
  var out = new Float64Array(nOut * 3);
  for (k = 0; k < nOut; k++) {
    var t2 = nCtrl * k / nOut, j0 = Math.floor(t2), v = t2 - j0;
    var v2 = v * v, v3 = v2 * v;
    var b0 = (1 - 3 * v + 3 * v2 - v3) / 6, b1 = (4 - 6 * v2 + 3 * v3) / 6;
    var b2b = (1 + 3 * v + 3 * v2 - 3 * v3) / 6, b3 = v3 / 6;
    var c0 = ((j0 - 1 + nCtrl * 2) % nCtrl) * 3, c1 = (j0 % nCtrl) * 3;
    var c2 = ((j0 + 1) % nCtrl) * 3, c3 = ((j0 + 2) % nCtrl) * 3;
    for (q = 0; q < 3; q++) {
      out[k * 3 + q] = C[c0 + q] * b0 + C[c1 + q] * b1 + C[c2 + q] * b2b + C[c3 + q] * b3;
    }
  }
  return { ctrl: C, poly: out, samples: M };
};

/* Gaussian elimination, partial pivoting, three right hand sides. */
function solve3(A, rhs, n) {
  var i, j, k, q;
  A = A.slice(); rhs = rhs.slice();
  for (k = 0; k < n; k++) {
    var piv = k, best = Math.abs(A[k * n + k]);
    for (i = k + 1; i < n; i++) {
      var v = Math.abs(A[i * n + k]);
      if (v > best) { best = v; piv = i; }
    }
    if (best < 1e-12) return null;
    if (piv !== k) {
      for (j = 0; j < n; j++) { var t = A[k * n + j]; A[k * n + j] = A[piv * n + j]; A[piv * n + j] = t; }
      for (q = 0; q < 3; q++) { var t2 = rhs[k * 3 + q]; rhs[k * 3 + q] = rhs[piv * 3 + q]; rhs[piv * 3 + q] = t2; }
    }
    var d = A[k * n + k];
    for (i = k + 1; i < n; i++) {
      var f = A[i * n + k] / d;
      if (f === 0) continue;
      for (j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      for (q = 0; q < 3; q++) rhs[i * 3 + q] -= f * rhs[k * 3 + q];
    }
  }
  var x = new Float64Array(n * 3);
  for (i = n - 1; i >= 0; i--) {
    for (q = 0; q < 3; q++) {
      var sum = rhs[i * 3 + q];
      for (j = i + 1; j < n; j++) sum -= A[i * n + j] * x[j * 3 + q];
      x[i * 3 + q] = sum / A[i * n + i];
    }
  }
  return x;
}

/* ------------------------------------------------------------------ */
/* 2 - mesh housekeeping                                               */
/* ------------------------------------------------------------------ */
/*  Splitting has to be watertight, and that only works if coincident
    corners really are one vertex: an STL arrives as loose triangles,
    so the first thing done to it is a weld.  The tolerance is tied to
    the model size rather than fixed, so a part modelled in metres
    welds as readily as one in millimetres.                         */
S.weld = function (pos, tol) {
  var n = pos.length / 3, i;
  var bx0 = Infinity, bx1 = -Infinity;
  for (i = 0; i < pos.length; i++) { if (pos[i] < bx0) bx0 = pos[i]; if (pos[i] > bx1) bx1 = pos[i]; }
  var q = tol || Math.max(1e-9, (bx1 - bx0) * 1e-6);
  var map = new Map(), out = [], idx = new Int32Array(n);
  for (i = 0; i < n; i++) {
    var x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    var key = Math.round(x / q) + "," + Math.round(y / q) + "," + Math.round(z / q);
    var hit = map.get(key);
    if (hit === undefined) { hit = out.length / 3; out.push(x, y, z); map.set(key, hit); }
    idx[i] = hit;
  }
  var tri = [];
  for (i = 0; i < n; i += 3) {
    var a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (a !== b && b !== c && c !== a) tri.push(a, b, c);
  }
  return { pos: out, idx: tri };
};

/*  How many edges have only one triangle on them.  A closed shell has
    none; anything else has a hole, and a hole in the model is a hole
    in whichever half inherits it, however clean the cut was.  Worth
    saying out loud at load time rather than leaving it to be found
    in a slicer.                                                   */
S.openEdges = function (m) {
  var e = new Map(), i, open = 0;
  for (i = 0; i < m.idx.length; i += 3) {
    var t = [m.idx[i], m.idx[i + 1], m.idx[i + 2]];
    for (var k = 0; k < 3; k++) {
      var a = t[k], b = t[(k + 1) % 3];
      var key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
      e.set(key, (e.get(key) || 0) + 1);
    }
  }
  e.forEach(function (v) { if (v === 1) open++; });
  return open;
};

S.bbox = function (pos) {
  var b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (var i = 0; i < pos.length; i += 3) {
    if (pos[i] < b.x0) b.x0 = pos[i]; if (pos[i] > b.x1) b.x1 = pos[i];
    if (pos[i + 1] < b.y0) b.y0 = pos[i + 1]; if (pos[i + 1] > b.y1) b.y1 = pos[i + 1];
    if (pos[i + 2] < b.z0) b.z0 = pos[i + 2]; if (pos[i + 2] > b.z1) b.z1 = pos[i + 2];
  }
  return b;
};

/* Area weighted vertex normals -- used to decide which way a texture
   pushes, and to shade. */
S.normals = function (m) {
  var n = new Float64Array(m.pos.length), i;
  for (i = 0; i < m.idx.length; i += 3) {
    var a = m.idx[i] * 3, b = m.idx[i + 1] * 3, c = m.idx[i + 2] * 3;
    var ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
    var vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (i = 0; i < n.length; i += 3) {
    var l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
};

/* ------------------------------------------------------------------ */
/* 3 - refinement                                                      */
/* ------------------------------------------------------------------ */
/*  A tread 2mm across cannot be cut into a triangle 40mm across, so
    the surface has to be given something to push on first.  Edges are
    marked, not triangles: a marked edge belongs to both triangles
    sharing it, so both split it in the same place and the mesh stays
    closed without any neighbour bookkeeping.  A triangle with one,
    two or three marked edges has one split pattern each, and the
    winding is carried through so normals never flip.              */
function emitSplit(a, b, c, m0, m1, m2, out) {
  var n = (m0 >= 0 ? 1 : 0) + (m1 >= 0 ? 1 : 0) + (m2 >= 0 ? 1 : 0);
  if (n === 0) { out.push(a, b, c); return; }
  if (n === 3) {
    out.push(a, m0, m2, m0, b, m1, m1, c, m2, m0, m1, m2); return;
  }
  if (n === 1) {
    if (m0 >= 0) out.push(a, m0, c, m0, b, c);
    else if (m1 >= 0) out.push(b, m1, a, m1, c, a);
    else out.push(c, m2, b, m2, a, b);
    return;
  }
  /* two marked: rotate so the unmarked edge is last */
  if (m2 < 0) out.push(m0, b, m1, a, m0, m1, a, m1, c);
  else if (m0 < 0) out.push(m1, c, m2, b, m1, m2, b, m2, a);
  else out.push(m2, a, m0, c, m2, m0, c, m0, b);
}

/*  Where the new point goes.
    ------------------------
    Splitting an edge at its straight midpoint adds triangles without
    adding any shape.  The surface stays exactly as faceted as the
    cage left it, so a tread pressed into it lands on flats and reads
    as a pattern stamped on a low-poly model -- which is what it is.
    More triangles make the flats smaller; they never stop being
    flats.

    So a refined point is not put at the midpoint.  Each edge is
    read as a cubic through its two ends, bent by the surface normal
    at each end -- the curved point-normal triangle, the same idea
    hardware tessellation uses.  Two useful properties: the new
    point depends only on that one edge, so both triangles sharing
    it agree to the last bit and the mesh stays closed; and it
    interpolates, so the vertices the SubD already gave us stay put
    and refining only ever adds the curve between them.

    With b210 = (2P1 + P2 - ((P2-P1).N1) N1)/3 and its mirror, the
    halfway point of that cubic falls out as the midpoint pulled in
    along the two normals by an eighth.  The new vertex carries a
    normal of its own, read off the matching quadratic, so the next
    pass has something true to bend against.                    */
function pnMid(pos, nrm, a, b, out) {
  var ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  var bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
  var ex = bx - ax, ey = by - ay, ez = bz - az;
  if (!nrm) { out[0] = (ax + bx) / 2; out[1] = (ay + by) / 2; out[2] = (az + bz) / 2; return; }
  var n1x = nrm[a * 3], n1y = nrm[a * 3 + 1], n1z = nrm[a * 3 + 2];
  var n2x = nrm[b * 3], n2y = nrm[b * 3 + 1], n2z = nrm[b * 3 + 2];
  var w1 = ex * n1x + ey * n1y + ez * n1z;        /* (P2-P1).N1 */
  var w2 = -(ex * n2x + ey * n2y + ez * n2z);     /* (P1-P2).N2 */
  out[0] = (ax + bx) / 2 - (w1 * n1x + w2 * n2x) / 8;
  out[1] = (ay + by) / 2 - (w1 * n1y + w2 * n2y) / 8;
  out[2] = (az + bz) / 2 - (w1 * n1z + w2 * n2z) / 8;
  /* and the quadratic normal at the same parameter */
  var d2 = ex * ex + ey * ey + ez * ez;
  var sx = n1x + n2x, sy = n1y + n2y, sz = n1z + n2z;
  var k = d2 > 1e-20 ? 2 * (ex * sx + ey * sy + ez * sz) / d2 : 0;
  var hx = sx - k * ex, hy = sy - k * ey, hz = sz - k * ez;
  var hl = Math.hypot(hx, hy, hz);
  if (hl > 1e-12) { hx /= hl; hy /= hl; hz /= hl; } else { hx = sx; hy = sy; hz = sz; }
  var vx = 0.25 * n1x + 0.5 * hx + 0.25 * n2x;
  var vy = 0.25 * n1y + 0.5 * hy + 0.25 * n2y;
  var vz = 0.25 * n1z + 0.5 * hz + 0.25 * n2z;
  var vl = Math.hypot(vx, vy, vz) || 1;
  out[3] = vx / vl; out[4] = vy / vl; out[5] = vz / vl;
}

/*  Asking about edges.
    -------------------
    The obvious shape for this is a predicate: hand in mark(i,j) and
    let the refine call it per edge.  That is what it used to be, and
    on a tread refine it cost three seconds out of four.  Not the
    test itself -- the call.  Half a dozen places in the app refine
    with their own predicate, so the one call site inside this loop
    sees a different function on every visit, the engine gives up
    specialising it, and the price is paid two and a half million
    times.

    So the question is asked in bulk instead.  Each pass gathers its
    unique edges into two flat arrays and calls opt.markAll once; the
    caller writes an ordinary loop over them, which is a loop over
    its own numbers and optimises the way any loop does.  Same test,
    same answers, one call instead of millions.  A plain mark(i,j) is
    still accepted for the handful of places where the edges are few
    and the clarity is worth more.

    onNew(index) is called for every vertex created, so a cap can
    drop its new points back onto its own surface instead.
    opt.normals is a per-vertex normal array; hand one in and the
    refine curves, growing the array as it goes.               */
S.refine = function (m, mark, opt) {
  opt = opt || {};
  var passes = opt.passes === undefined ? 6 : opt.passes;
  var maxTris = opt.maxTris || 900000;
  var markAll = opt.markAll || null;
  var pos = m.pos.slice(), idx = m.idx;
  /* a typed array cannot grow; take a plain copy and hand it back */
  var nrm = opt.normals ? (opt.normals.push ? opt.normals : Array.from(opt.normals)) : null;
  if (nrm) opt.normals = nrm;
  var tmp = [0, 0, 0, 0, 0, 1];
  var born = opt.onNew || null;
  for (var pass = 0; pass < passes; pass++) {
    if (idx.length / 3 >= maxTris) break;
    var seen = new Map(), ea = [], eb = [], i, k;
    /* which edge each corner of each triangle is, so the last step
       can look the answer up by number instead of hashing again */
    var eref = new Int32Array(idx.length);

    /* 1 - every edge in the mesh, once, lowest index first */
    for (i = 0; i < idx.length; i += 3) {
      for (k = 0; k < 3; k++) {
        var x = idx[i + k], y = idx[i + (k + 1) % 3];
        var lo = x < y ? x : y, hi = x < y ? y : x;
        var key = lo * 4294967296 + hi;
        var e = seen.get(key);
        if (e === undefined) { e = ea.length; seen.set(key, e); ea.push(lo); eb.push(hi); }
        eref[i + k] = e;
      }
    }

    /* 2 - which of them to halve */
    var ne = ea.length, flags = new Uint8Array(ne);
    if (markAll) markAll(ea, eb, ne, pos, flags);
    else for (i = 0; i < ne; i++) flags[i] = mark(ea[i], eb[i], pos) ? 1 : 0;

    /* 3 - the new points, on the curve between their two ends */
    var born_ = new Int32Array(ne).fill(-1), any = false;
    for (i = 0; i < ne; i++) {
      if (!flags[i]) continue;
      k = pos.length / 3;
      pnMid(pos, nrm, ea[i], eb[i], tmp);
      pos.push(tmp[0], tmp[1], tmp[2]);
      if (nrm) nrm.push(tmp[3], tmp[4], tmp[5]);
      born_[i] = k;
      if (born) born(k, ea[i], eb[i], pos);
      any = true;
    }
    if (!any) break;

    /* 4 - and the triangles that have to change because of them */
    var out = [];
    for (i = 0; i < idx.length; i += 3) {
      emitSplit(idx[i], idx[i + 1], idx[i + 2],
                born_[eref[i]], born_[eref[i + 1]], born_[eref[i + 2]], out);
    }
    idx = out;
  }
  return nrm ? { pos: pos, idx: idx, nrm: nrm } : { pos: pos, idx: idx };
};

/* Convenience: split every edge longer than len, inside a region. */
S.refineTo = function (m, len, inRegion, opt) {
  var l2 = len * len;
  opt = opt || {};
  opt.markAll = function (ea, eb, n, pos, flags) {
    for (var i = 0; i < n; i++) {
      var a = ea[i], b = eb[i];
      var dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2];
      if (dx * dx + dy * dy + dz * dz <= l2) continue;
      flags[i] = (!inRegion || inRegion(a, pos) || inRegion(b, pos)) ? 1 : 0;
    }
  };
  return S.refine(m, null, opt);
};

/* ------------------------------------------------------------------ */
/* 4 - the split                                                       */
/* ------------------------------------------------------------------ */
/*  Every vertex arrives with a signed number: negative belongs to the
    sole, positive to the upper.  Nothing here cares where that came
    from -- it is the wrap distance now, it was a drawn patch before,
    and a sign test is a sign test.  A triangle whose three vertices
    agree goes whole to one side; one that disagrees is cut on the
    two edges that change sign, giving a triangle on the lone
    vertex's side and a quad on the other.  The cut point for an edge
    is worked out once and shared, so the segments left behind close
    into loops exactly rather than nearly.

    Vertices sitting exactly on the boundary are nudged up rather
    than handled as a case of their own: the bias is far below print
    resolution and removes every degenerate split at a stroke.   */
S.split = function (m, dIn, opt) {
  opt = opt || {};
  var n = m.pos.length / 3, i;
  var d = new Float64Array(n);
  var eps = opt.eps || 1e-7;
  for (i = 0; i < n; i++) d[i] = Math.abs(dIn[i]) < eps ? eps : dIn[i];

  /*  Normals ride along if they are handed in.  They are the only
      record of what the surface was doing before it was cut into
      triangles, and everything downstream -- shading, the curved
      refine, which way the tread pushes -- reads better off them
      than off an average of the facets that replaced them.    */
  var nIn = opt.normals || null;
  var up = { pos: [], idx: [] }, lo = { pos: [], idx: [] };
  if (nIn) { up.nrm = []; lo.nrm = []; }
  var upMap = new Map(), loMap = new Map();      // old vertex -> new
  var cutMap = new Map();                        // edge key -> {u, l, p}
  var segs = [];                                 // pairs of cut ids
  var cutPts = [];                               // [x,y,z] per cut id

  function take(part, map, i) {
    var k = map.get(i);
    if (k === undefined) {
      k = part.pos.length / 3;
      part.pos.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
      if (nIn) part.nrm.push(nIn[i * 3], nIn[i * 3 + 1], nIn[i * 3 + 2]);
      map.set(i, k);
    }
    return k;
  }
  function cut(a, b) {
    var key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    var hit = cutMap.get(key);
    if (hit) return hit;
    var lo_ = a < b ? a : b, hi_ = a < b ? b : a;   // canonical order, so
    var t = d[lo_] / (d[lo_] - d[hi_]);             // both triangles agree
    var x = lerp(m.pos[lo_ * 3], m.pos[hi_ * 3], t);
    var y = lerp(m.pos[lo_ * 3 + 1], m.pos[hi_ * 3 + 1], t);
    var z = lerp(m.pos[lo_ * 3 + 2], m.pos[hi_ * 3 + 2], t);
    hit = { id: cutPts.length / 3, u: -1, l: -1 };
    cutPts.push(x, y, z);
    hit.u = up.pos.length / 3; up.pos.push(x, y, z);
    hit.l = lo.pos.length / 3; lo.pos.push(x, y, z);
    if (nIn) {
      var nx = lerp(nIn[lo_ * 3], nIn[hi_ * 3], t);
      var ny = lerp(nIn[lo_ * 3 + 1], nIn[hi_ * 3 + 1], t);
      var nz = lerp(nIn[lo_ * 3 + 2], nIn[hi_ * 3 + 2], t);
      var nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      up.nrm.push(nx, ny, nz); lo.nrm.push(nx, ny, nz);
    }
    cutMap.set(key, hit);
    return hit;
  }

  for (i = 0; i < m.idx.length; i += 3) {
    var A = m.idx[i], B = m.idx[i + 1], C = m.idx[i + 2];
    var pa = d[A] > 0, pb = d[B] > 0, pc = d[C] > 0;
    var cnt = (pa ? 1 : 0) + (pb ? 1 : 0) + (pc ? 1 : 0);
    if (cnt === 3) { up.idx.push(take(up, upMap, A), take(up, upMap, B), take(up, upMap, C)); continue; }
    if (cnt === 0) { lo.idx.push(take(lo, loMap, A), take(lo, loMap, B), take(lo, loMap, C)); continue; }
    /* rotate so P is the lone vertex and Q,R are the pair */
    var P, Q, R, alone;
    if (cnt === 1) { alone = true; if (pa) { P = A; Q = B; R = C; } else if (pb) { P = B; Q = C; R = A; } else { P = C; Q = A; R = B; } }
    else { alone = false; if (!pa) { P = A; Q = B; R = C; } else if (!pb) { P = B; Q = C; R = A; } else { P = C; Q = A; R = B; } }
    var M = cut(P, Q), N = cut(R, P);
    var pSide = (cnt === 1) ? up : lo, pMap = (cnt === 1) ? upMap : loMap;
    var qSide = (cnt === 1) ? lo : up, qMap = (cnt === 1) ? loMap : upMap;
    var pKey = (cnt === 1) ? "u" : "l", qKey = (cnt === 1) ? "l" : "u";
    pSide.idx.push(take(pSide, pMap, P), M[pKey], N[pKey]);
    var q = take(qSide, qMap, Q), r = take(qSide, qMap, R);
    qSide.idx.push(M[qKey], q, r, M[qKey], r, N[qKey]);
    segs.push(M.id, N.id);
  }

  var loops = S.loops(segs, cutPts);
  /* the cut points are already vertices of both parts -- the caps must
     reuse those indices, not copies of them, or the seam reads as a
     hole to every slicer that checks */
  var nCut = cutPts.length / 3;
  var upIdx = new Int32Array(nCut), loIdx = new Int32Array(nCut);
  cutMap.forEach(function (h) { upIdx[h.id] = h.u; loIdx[h.id] = h.l; });
  /*  The surface the caps sit on is fitted to the cut itself -- there
      is no patch handed in any more, so the loop is the only thing
      that knows where the top of the sole should be.            */
  var field = opt.capField || null;
  if (!opt.noCap) {
    if (!field) field = S.LoopField(cutPts, loops, S.bbox(m.pos));
    S.cap(lo, loops, cutPts, field, +1, opt, loIdx);
    S.cap(up, loops, cutPts, field, -1, opt, upIdx);
  }
  /*  and which vertices of each half ended up on the seam, because
      the tread has to know where to stop and the only honest way to
      measure that is from the seam itself.                      */
  var upSeam = [], loSeam = [];
  for (i = 0; i < nCut; i++) { upSeam.push(upIdx[i]); loSeam.push(loIdx[i]); }
  return { upper: up, lower: lo, loops: loops, cutPts: cutPts, field: field,
           upperSeam: upSeam, lowerSeam: loSeam };
};

/*  Which way the cap surface faces at a point: the field is a
    height over the plan, so its normal is its two slopes and a one,
    turned to face away from the body.                           */
function fieldNormal(field, x, y, sign, out) {
  var h = 0.5;
  var gx = (field.at(x + h, y) - field.at(x - h, y)) / (2 * h);
  var gy = (field.at(x, y + h) - field.at(x, y - h)) / (2 * h);
  var l = Math.hypot(gx, gy, 1) || 1;
  out[0] = -gx / l * sign; out[1] = -gy / l * sign; out[2] = sign / l;
}

/* Thread the cut segments into closed loops.  A clean manifold cut
   gives every point exactly two neighbours; where it does not, the
   walk takes whichever neighbour is still unused and stops when it
   runs out, which leaves an open chain that is simply dropped. */
S.loops = function (segs, pts) {
  var adj = new Map(), i;
  function push(a, b) { var l = adj.get(a); if (!l) { l = []; adj.set(a, l); } l.push(b); }
  for (i = 0; i < segs.length; i += 2) { push(segs[i], segs[i + 1]); push(segs[i + 1], segs[i]); }
  var seen = new Set(), out = [];
  adj.forEach(function (_, start) {
    if (seen.has(start)) return;
    var loop = [], cur = start, prev = -1, guard = 0;
    while (cur !== undefined && !seen.has(cur) && guard++ < 2000000) {
      seen.add(cur); loop.push(cur);
      var nb = adj.get(cur) || [], nxt;
      for (i = 0; i < nb.length; i++) if (nb[i] !== prev && !seen.has(nb[i])) { nxt = nb[i]; break; }
      prev = cur; cur = nxt;
    }
    if (loop.length >= 3) out.push(loop);
  });
  return out;
};

/*  Cap a side.  Every loop point already lies on the patch, so the
    cap is the loop's own plan outline triangulated and then lifted
    back onto the surface.  Ear clipping only ever joins points that
    are already there, so the first pass is a set of flat chords; the
    refine that follows splits the long interior ones and drops each
    new point onto the patch, which bends the cap into the surface
    while leaving the boundary edges -- the ones shared with the body
    -- untouched, so no T junction opens up along the seam.        */
S.cap = function (part, loops, pts, field, up, opt, ownIdx) {
  var target = opt && opt.capEdge ? opt.capEdge : 0, fn = [0, 0, 1];
  for (var li = 0; li < loops.length; li++) {
    var loop = loops[li];
    if (loop.length < 3) continue;
    var cont = [], i, area = 0;
    for (i = 0; i < loop.length; i++) cont.push(new root.THREE.Vector2(pts[loop[i] * 3], pts[loop[i] * 3 + 1]));
    for (i = 0; i < cont.length; i++) {
      var p = cont[i], q = cont[(i + 1) % cont.length];
      area += p.x * q.y - q.x * p.y;
    }
    if (Math.abs(area) < 1e-6) continue;
    var flip = area < 0;
    if (flip) { cont.reverse(); loop = loop.slice().reverse(); }
    var tris;
    try { tris = root.THREE.ShapeUtils.triangulateShape(cont, []); }
    catch (e) { continue; }
    if (!tris || !tris.length) continue;

    /* local cap mesh -- outline points first, so after refining they
       are still 0..nBoundary-1 and can be mapped back onto the body */
    var cpos = [], cidx = [];
    for (i = 0; i < loop.length; i++)
      cpos.push(pts[loop[i] * 3], pts[loop[i] * 3 + 1], pts[loop[i] * 3 + 2]);
    var nBoundary = loop.length;
    for (i = 0; i < tris.length; i++) cidx.push(tris[i][0], tris[i][1], tris[i][2]);
    var cm = { pos: cpos, idx: cidx };
    /*  Refining the cap by length alone is what used to make it the
        heaviest thing in the part: ear clipping a loop of a thousand
        points leaves chords the width of the shoe, and halving every
        one of them until it is under the target buries a flat face
        in triangles it has no use for.  So length is only the first
        half of the test.  The second asks whether the chord is
        actually missing the surface -- its midpoint against the
        field -- and a chord that already lies on it is left alone
        however long it is.  The cap ends up dense where it curves
        and sparse where it does not, which is the only place the
        density was ever doing anything.                        */
    if (target > 0) {
      var lim = target * target, far = lim * 36, tol = 0.08;
      cm = S.refine(cm, function (a, b, pos) {
        /* never touch an edge of the outline: it is shared with the body */
        if (a < nBoundary && b < nBoundary && Math.abs(a - b) === 1) return false;
        if (a < nBoundary && b < nBoundary && Math.abs(a - b) === nBoundary - 1) return false;
        var dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1];
        var d2 = dx * dx + dy * dy;
        if (d2 <= lim) return false;
        if (d2 > far) return true;
        var mx = (pos[a * 3] + pos[b * 3]) / 2, my = (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2;
        var mz = (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2;
        return Math.abs(field.at(mx, my) - mz) > tol;
      }, {
        passes: 7, maxTris: 200000,
        onNew: function (k, a, b, pos) { pos[k * 3 + 2] = field.at(pos[k * 3], pos[k * 3 + 1]); }
      });
    }
    /* merge, winding so the cap faces away from the body.  Outline
       points resolve to the vertices the body already has; only the
       points the refine invented are new. */
    var nLocal = cm.pos.length / 3, map = new Int32Array(nLocal);
    for (i = 0; i < nLocal; i++) {
      if (i < nBoundary && ownIdx) map[i] = ownIdx[loop[i]];
      else {
        map[i] = part.pos.length / 3;
        part.pos.push(cm.pos[i * 3], cm.pos[i * 3 + 1], cm.pos[i * 3 + 2]);
        if (part.nrm) {
          fieldNormal(field, cm.pos[i * 3], cm.pos[i * 3 + 1], up > 0 ? 1 : -1, fn);
          part.nrm.push(fn[0], fn[1], fn[2]);
        }
      }
    }
    for (i = 0; i < cm.idx.length; i += 3) {
      var a2 = map[cm.idx[i]], b2 = map[cm.idx[i + 1]], c2 = map[cm.idx[i + 2]];
      if (a2 === b2 || b2 === c2 || c2 === a2) continue;
      if (up > 0) part.idx.push(a2, b2, c2); else part.idx.push(a2, c2, b2);
    }
  }
};

/* ------------------------------------------------------------------ */
/* 5 - patterns                                                        */
/* ------------------------------------------------------------------ */
/*  Every pattern is one function of two numbers returning a height in
    0..1, where 1 is land -- the surface as it was -- and 0 is the
    bottom of the groove.  Keeping them all to that one contract means
    the tread on the sole and the relief on the upper run through the
    same displacement code; only the two numbers handed in differ.
    On the sole they are millimetres of x and y, so a tread stays put
    when the shoe is re-split.  On the upper they are length along the
    shoe and arc around it, so a weave does not stretch over the
    instep.  A third argument carries the raw point for the patterns
    that are genuinely three dimensional.                           */

function mod(a, n) { return ((a % n) + n) % n; }
function rot(a, b, ang) {
  var c = Math.cos(ang), s = Math.sin(ang);
  return [a * c - b * s, a * s + b * c];
}
/* flat-top hexagon, signed, negative inside, r is the inradius */
function hexSDF(px, py, r) {
  var kx = -0.8660254037844386, ky = 0.5, kz = 0.5773502691896257;
  px = Math.abs(px); py = Math.abs(py);
  var d = 2 * Math.min(0, kx * px + ky * py);
  px -= d * kx; py -= d * ky;
  px -= Math.min(Math.max(px, -kz * r), kz * r);
  return (py - r < 0 ? -1 : 1) * Math.hypot(px, py);
}
/* offset to the centre of the nearest cell in a hex lattice */
function hexLocal(px, py, s) {
  var rx = s * 1.7320508075688772, ry = s * 1.5;
  var ax = mod(px, rx) - rx * 0.5, ay = mod(py, ry) - ry * 0.5;
  var bx = mod(px + rx * 0.5, rx) - rx * 0.5, by = mod(py + ry * 0.5, ry) - ry * 0.5;
  return (ax * ax + ay * ay < bx * bx + by * by) ? [ax, ay] : [bx, by];
}
/* a groove of width w about zero, with edge softness from P.sharp */
function bar(v, w, soft) {
  return smoothstep(w * 0.5, w * 0.5 + soft, Math.abs(v));
}

var P5 = function (P, k, d) { return P[k] === undefined ? d : P[k]; };

/*  tread: what goes on the ground.  1 is the contact face.  */
S.TREADS = {
  none:     { label: "None",            f: function () { return 1; } },

  lugs:     { label: "Lug blocks",      f: function (a, b, P) {
    var s = P.scale, g = s * P5(P, "gap", 0.3), soft = s * 0.06 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle), u = mod(r[0], s) - s * 0.5, v = mod(r[1], s) - s * 0.5;
    var hw = (s - g) * 0.5, rad = hw * 0.35;
    /* rounded square: distance to a rounded rectangle, land inside */
    var dx = Math.abs(u) - (hw - rad), dy = Math.abs(v) - (hw - rad);
    var d = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rad;
    return 1 - smoothstep(-soft, soft, d);
  } },

  chevron:  { label: "Tire chevron",    f: function (a, b, P) {
    var s = P.scale, soft = s * 0.08 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle);
    /* fold across the centreline so the bars meet in a V */
    var u = r[0] + Math.abs(r[1]) * P5(P, "skew", 0.65);
    var v = mod(u, s) - s * 0.5;
    var land = bar(v, s * P5(P, "gap", 0.42), soft);
    /* a shallow channel straight up the middle, as a tire has */
    var mid = 1 - 0.75 * (1 - smoothstep(s * 0.1, s * 0.3, Math.abs(r[1])));
    return Math.min(land, mid);
  } },

  contour:  { label: "Topography",      f: function (a, b, P) {
    var s = P.scale, n = fbm(a / (s * 3.2), b / (s * 3.2), 4);
    var bands = P5(P, "bands", 7);
    var t = fract(n * bands);
    var soft = 0.10 * (1.2 - P.sharp);
    /* a terrace per band, with the step cut on the band edge */
    var step = Math.floor(n * bands) / bands;
    var edge = smoothstep(0, soft, t) * (1 - smoothstep(1 - soft, 1, t));
    return clamp(0.25 + 0.75 * step, 0, 1) * (0.35 + 0.65 * edge);
  } },

  hexpads:  { label: "Hex pads",        f: function (a, b, P) {
    var s = P.scale * 0.6, soft = s * 0.12 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle), h = hexLocal(r[0], r[1], s);
    return 1 - smoothstep(-soft, soft, hexSDF(h[0], h[1], s * P5(P, "gap", 0.72)));
  } },

  sipes:    { label: "Sipes",           f: function (a, b, P) {
    var s = P.scale, soft = s * 0.05 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle);
    var wob = Math.sin(r[1] / s * 2.1) * s * 0.22;
    return bar(mod(r[0] + wob, s) - s * 0.5, s * 0.14, soft);
  } },

  knurl:    { label: "Diamond knurl",   f: function (a, b, P) {
    var s = P.scale, soft = s * 0.07 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle + Math.PI / 4);
    var u = bar(mod(r[0], s) - s * 0.5, s * P5(P, "gap", 0.3), soft);
    var v = bar(mod(r[1], s) - s * 0.5, s * P5(P, "gap", 0.3), soft);
    return Math.min(u, v);
  } },

  herring:  { label: "Herringbone",     f: function (a, b, P) {
    var s = P.scale, soft = s * 0.07 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle);
    var row = Math.floor(r[1] / s);
    var dir = (mod(row, 2) < 1) ? 1 : -1;
    var u = r[0] * 0.7071 + dir * (mod(r[1], s) - s * 0.5) * 0.7071;
    return bar(mod(u, s * 0.75) - s * 0.375, s * 0.42, soft);
  } },

  waffle:   { label: "Waffle",          f: function (a, b, P) {
    var s = P.scale, soft = s * 0.06 * (1.2 - P.sharp);
    var r = rot(a, b, P.angle);
    var u = bar(mod(r[0], s) - s * 0.5, s * P5(P, "gap", 0.22), soft);
    var v = bar(mod(r[1], s) - s * 0.5, s * P5(P, "gap", 0.22), soft);
    return Math.min(u, v);
  } },

  ripple:   { label: "Ripples",         f: function (a, b, P) {
    var s = P.scale, soft = s * 0.07 * (1.2 - P.sharp);
    /* two centres, forefoot and heel, the way a court sole is laid out */
    var c = P5(P, "centres", [[0.26, 0], [0.80, 0]]);
    var best = 1e9;
    for (var i = 0; i < c.length; i++) {
      var d = Math.hypot(a - c[i][0], b - c[i][1]);
      best = Math.min(best, mod(d, s) - s * 0.5);
    }
    return bar(best, s * 0.45, soft);
  } },

  bumps:    { label: "Organic bumps",   f: function (a, b, P) {
    var s = P.scale;
    var n = fbm(a / s, b / s, 3);
    return clamp(smoothstep(0.38, 0.62, n) * 0.85 + 0.15, 0, 1);
  } }
};

/* ------------------------------------------------------------------ */
/* 6 - displacement                                                    */
/* ------------------------------------------------------------------ */
/*  The pattern is cut INTO the part, never grown out of it: land
    stays where the surface already was and everything else lifts
    away from the ground.  That keeps the footprint the shoe was
    split on as the real contact face, which is also the face it is
    printed on, so nothing has to be propped up on a tread.

    A part can carry more than one treatment at once, each with its
    own weight over the surface, and that is what makes the seam
    disappear.  The sole is given two: the upper's own texture,
    weighted hardest right at the cut, and the tread, weighted
    hardest underneath.  Where they cross they are mixed, so the
    tread grows out of the upper instead of starting at a line.
    Both the shape and the depth are mixed, which matters -- a 2mm
    tread butting straight onto a 0.4mm pixel field would read as a
    step however well the patterns themselves lined up.

    A layer is:
      field    per-vertex heights, for the surface-driven modes
      pattern  (a,b,params,xyz) -> height, for the tiling ones
      coord    (x,y,z) -> [a,b] for that pattern
      depth    millimetres at full strength
      dir      "normal", or a fixed direction to push along
      weight   (x,y,z,nx,ny,nz,i) -> 0..1
      facing   only act where the normal agrees with this            */
S.displace = function (m, layers, opt) {
  opt = opt || {};
  var n = m.pos.length / 3, i, L, pos = m.pos;
  /*  Prefer the normals handed in: after a curved refine they
      describe the surface the points were placed on, which the
      flat-triangle average no longer quite does.              */
  var nrm = opt.normals || S.normals(m);
  var out = pos.slice();
  for (i = 0; i < n; i++) {
    var x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    var nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    var dx = 0, dy = 0, dz = 0;
    for (L = 0; L < layers.length; L++) {
      var la = layers[L];
      var w = la.weight ? la.weight(x, y, z, nx, ny, nz, i) : 1;
      if (w <= 0) continue;
      if (la.facing) {
        var dot = nx * la.facing[0] + ny * la.facing[1] + nz * la.facing[2];
        w *= smoothstep(la.facingLo === undefined ? 0.25 : la.facingLo,
                        la.facingHi === undefined ? 0.72 : la.facingHi, dot);
        if (w <= 0) continue;
      }
      var h;
      if (la.field) h = la.field[i];
      else {
        var ab = la.coord(x, y, z, nx, ny, nz, i);
        h = la.pattern(ab[0], ab[1], la.params, [x, y, z]);
      }
      var push = (1 - clamp(h, 0, 1)) * la.depth * w;
      if (push === 0) continue;
      if (la.dir === "normal") { dx += nx * push; dy += ny * push; dz += nz * push; }
      else { dx += la.dir[0] * push; dy += la.dir[1] * push; dz += la.dir[2] * push; }
    }
    out[i * 3] = x - dx; out[i * 3 + 1] = y - dy; out[i * 3 + 2] = z - dz;
  }
  return { pos: out, idx: m.idx };
};

/* ------------------------------------------------------------------ */
/* 7 - binary STL out                                                  */
/* ------------------------------------------------------------------ */
S.stl = function (parts, name) {
  var tris = 0, i, k;
  for (k = 0; k < parts.length; k++) tris += parts[k].idx.length / 3;
  var buf = new ArrayBuffer(84 + tris * 50), dv = new DataView(buf);
  var head = "sole editor -- " + (name || "part");
  for (i = 0; i < 80; i++) dv.setUint8(i, i < head.length ? head.charCodeAt(i) : 32);
  dv.setUint32(80, tris, true);
  var o = 84;
  for (k = 0; k < parts.length; k++) {
    var m = parts[k];
    for (i = 0; i < m.idx.length; i += 3) {
      var a = m.idx[i] * 3, b = m.idx[i + 1] * 3, c = m.idx[i + 2] * 3;
      var ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
      var vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
      dv.setFloat32(o + 12, m.pos[a], true); dv.setFloat32(o + 16, m.pos[a + 1], true); dv.setFloat32(o + 20, m.pos[a + 2], true);
      dv.setFloat32(o + 24, m.pos[b], true); dv.setFloat32(o + 28, m.pos[b + 1], true); dv.setFloat32(o + 32, m.pos[b + 2], true);
      dv.setFloat32(o + 36, m.pos[c], true); dv.setFloat32(o + 40, m.pos[c + 1], true); dv.setFloat32(o + 44, m.pos[c + 2], true);
      dv.setUint16(o + 48, 0, true);
      o += 50;
    }
  }
  return buf;
};

})(typeof window !== "undefined" ? window : globalThis);
