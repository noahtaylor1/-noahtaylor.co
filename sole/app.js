/* ====================================================================
   sole/app.js -- the interface.

   The shape of the thing: a model is loaded and squared up so the
   sole lies on z=0 with the length along x.  Four sections are drawn
   on the four sides of its bounding box.  Those sections bound a
   Coons patch, the patch splits the mesh, and each half then takes a
   texture of its own.  Everything downstream of the curves is
   recomputed from them, so a curve can be nudged and the split run
   again without reloading anything.
   ==================================================================== */
(function () {
"use strict";
var S = window.SOLE, T = window.THREE;

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */
var ST = {
  raw: null,            // welded mesh, straight from the file
  model: null,          // the same mesh, squared up
  box: null,            // its bounding box
  fine: null,           // refined, and the mesh the wrap is measured on
  dist: null,           // surface distance from the underside, per vertex
  distPre: null,        // the pre-refine length `dist` was built at
  curve: null,          // the bite line, faired into a degree-3 spline
  curveKey: null,       // what that curve was built from
  field: null,          // the cut surface, fitted to the faired curve
  fieldKey: null,       // which curve that surface was built from
  res: null,            // { upper, lower } after a split
  tex: null,            // { upper, lower } after a texture
  view: "iso",
  part: "both",
  name: "shoe",
  det: 1                // sign of the orientation transform
};

/*  Four hues, kept dark and unsaturated enough to read as annotation
    on a grey stage rather than as decoration.  They are the only
    colour anywhere in the tool; everything else is black on white or
    white on grey.                                                  */
var $ = function (id) { return document.getElementById(id); };
function status(msg, kind) {
  var el = $("status");
  el.textContent = msg;
  el.className = kind || "";
}
function busy(on, msg) {
  $("spin").className = on ? "on" : "";
  if (on && msg) $("spin").textContent = msg;
}

/* ------------------------------------------------------------------ */
/* scene                                                               */
/* ------------------------------------------------------------------ */
var host = $("view");
var renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(host.clientWidth, host.clientHeight);
host.appendChild(renderer.domElement);

renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;

var scene = new T.Scene();
scene.background = new T.Color(0x8d8d8d);

var camP = new T.PerspectiveCamera(38, 1, 0.5, 20000);
var camO = new T.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
var cam = camP;
var controls = new T.OrbitControls(cam, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.12;

/*  A soft box over the shoulder, a weak bounce from the other side
    and a wide ambient -- a white part on a grey sweep, which is how
    these are looked at anyway.  Only the key casts, so the contact
    shadow stays a single clean one.                               */
scene.add(new T.HemisphereLight(0xffffff, 0x6e6e6e, 0.72));
var key = new T.DirectionalLight(0xffffff, 0.62);
key.position.set(260, -380, 520); key.castShadow = true;
key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0012;
scene.add(key); scene.add(key.target);
var fill = new T.DirectionalLight(0xffffff, 0.2); fill.position.set(-320, 260, 120); scene.add(fill);
/*  and one up from the floor, because the tread is on the underside and
    that is the face this tool exists to look at.  Weak enough that from
    above it reads as bounce off the bed, not a second key.            */
var under = new T.DirectionalLight(0xffffff, 0.34); under.position.set(90, 140, -460);
scene.add(under);

var grid = new T.GridHelper(400, 40, 0x7b7b7b, 0x868686);
grid.rotation.x = Math.PI / 2;        // three's grid is xz; the bed is xy
scene.add(grid);
var gridOn = true, shadowOn = true;

/* the sweep the shadow lands on -- invisible except for the shadow */
var stage = new T.Mesh(new T.PlaneGeometry(4000, 4000),
                       new T.ShadowMaterial({ opacity: 0.26 }));
stage.receiveShadow = true; stage.position.z = -0.05;
scene.add(stage);

var gRoot = new T.Group(); scene.add(gRoot);       // model + halves
var gCurve = new T.Group(); scene.add(gCurve);     // sections
var gSrf = new T.Group(); scene.add(gSrf);         // the split surface

// every shell here is open somewhere - the buck's ankle, a half before its cap -
// so single-sided faces would vanish the moment you look into the opening.
var MAT = {
  model: new T.MeshPhongMaterial({ color: 0xf0f0f0, specular: 0x1c1c1c, shininess: 14,
                                   side: T.DoubleSide, shadowSide: T.DoubleSide }),
  upper: new T.MeshPhongMaterial({ color: 0xf4f4f4, specular: 0x1c1c1c, shininess: 14,
                                   side: T.DoubleSide, shadowSide: T.DoubleSide }),
  sole:  new T.MeshPhongMaterial({ color: 0xc6c6c6, specular: 0x161616, shininess: 20,
                                   side: T.DoubleSide, shadowSide: T.DoubleSide }),
  srf:   new T.MeshPhongMaterial({ color: 0x141414, opacity: 0.17, transparent: true,
                                   side: T.DoubleSide, depthWrite: false })
};

function meshOf(m, mat) {
  var g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(Float32Array.from(m.pos), 3));
  g.setIndex(Array.from(m.idx));
  /*  A part that came through the split still knows which way its
      surface faced before it was triangles; shade it with that and
      the cage stops showing through.  A textured part does not --
      the tread IS the shape now -- so that one is averaged.     */
  if (m.nrm && m.nrm.length === m.pos.length)
    g.setAttribute("normal", new T.Float32BufferAttribute(Float32Array.from(m.nrm), 3));
  else g.computeVertexNormals();
  var mesh = new T.Mesh(g, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
function clear(group) {
  while (group.children.length) {
    var c = group.children.pop();
    if (c.geometry) c.geometry.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* views                                                               */
/* ------------------------------------------------------------------ */
/*  The four section views are orthographic and square to the model,
    so a point clicked on screen is the point on the plane -- no
    parallax to correct for and no guessing at depth.  Iso stays
    perspective because the part simply reads better that way.     */
/*  pos is where the camera sits, as a multiple of the model size out
    from the middle of it.  Each section view sits square on the face
    of the bounding box its curve is drawn on: Left looks at the y-min
    face, Heel at the x-min end, and so on.                        */
var VIEW = {
  iso:    { pos: [ 0.95, -1.3, 0.8], up: [0, 0, 1], ortho: false },
  left:   { pos: [ 0, -1,  0], up: [0, 0, 1], ortho: true },
  right:  { pos: [ 0,  1,  0], up: [0, 0, 1], ortho: true },
  heel:   { pos: [-1,  0,  0], up: [0, 0, 1], ortho: true },
  toe:    { pos: [ 1,  0,  0], up: [0, 0, 1], ortho: true },
  top:    { pos: [ 0,  0,  1], up: [0, 1, 0], ortho: true },
  bottom: { pos: [ 0,  0, -1], up: [0, 1, 0], ortho: true }
};

function modelSpan() {
  var b = ST.box;
  if (!b) return 300;
  return Math.max(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0) || 300;
}
function modelMid() {
  var b = ST.box;
  if (!b) return new T.Vector3(0, 0, 0);
  return new T.Vector3((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
}

function setView(v) {
  var V = VIEW[v]; if (!V) return;
  ST.view = v;
  var mid = modelMid(), D = modelSpan() * 2.4;
  var newCam = V.ortho ? camO : camP;
  if (newCam !== cam) {
    cam = newCam;
    controls.dispose();
    controls = new T.OrbitControls(cam, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.12;
  }
  cam.up.set(V.up[0], V.up[1], V.up[2]);
  cam.position.set(mid.x + V.pos[0] * D, mid.y + V.pos[1] * D, mid.z + V.pos[2] * D);
  controls.target.copy(mid);
  if (V.ortho) fitOrtho();
  cam.lookAt(mid);
  controls.update();
  Array.prototype.forEach.call(document.querySelectorAll("#views button"), function (b) {
    b.className = b.dataset.v === v ? "on" : "";
  });
  resize();
}

function fitOrtho() {
  var w = host.clientWidth || 1, h = host.clientHeight || 1;
  var span = modelSpan() * 0.72, a = w / h;
  camO.left = -span * a; camO.right = span * a;
  camO.top = span; camO.bottom = -span;
  camO.updateProjectionMatrix();
}

function resize() {
  var w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h);
  camP.aspect = w / h; camP.updateProjectionMatrix();
  fitOrtho();
}
window.addEventListener("resize", resize);

(function loop() {
  requestAnimationFrame(loop);
  controls.update();
  /* from under the bed the floor would be between the eye and the shoe,
     so the bed gets out of the way rather than hiding the sole */
  var below = cam.position.z < 0.5;
  grid.visible = gridOn && !below;
  stage.visible = shadowOn && !below;
  renderer.render(scene, cam);
})();

/* ------------------------------------------------------------------ */
/* loading                                                             */
/* ------------------------------------------------------------------ */
var rhinoP = null;
function ensureRhino() {
  if (rhinoP) return rhinoP;
  rhinoP = new Promise(function (ok, no) {
    if (window.rhino3dm) return ok();
    var s = document.createElement("script");
    s.src = "vendor/rhino3dm.min.js";
    s.onload = ok; s.onerror = function () { no(new Error("could not load vendor/rhino3dm.min.js")); };
    document.head.appendChild(s);
  }).then(function () {
    return window.rhino3dm({ locateFile: function (f) { return "vendor/" + f; } });
  });
  return rhinoP;
}

/*  Rhino hands a SubD over as its control cage -- a few dozen faces,
    which is the whole point of modelling the buck that way.  The
    cage is not the surface though, so it is run through Catmull-Clark
    the agreed number of times before anything is measured off it.
    Each level quadruples the face count and costs almost nothing,
    which is what makes a level slider worth having at all.        */
function meshFrom3dm(rhino, buffer) {
  var doc = rhino.File3dm.fromByteArray(new Uint8Array(buffer));
  if (!doc) throw new Error("could not read that .3dm");
  var ev = function (e) { return (e && e.value !== undefined) ? e.value : e; };
  var lev = +$("subdlev").value;
  var pos = [], kinds = { subd: 0, mesh: 0, brep: 0, ext: 0, skip: 0 };

  function addRhinoMesh(m) {
    var vl = m.vertices(), fl = m.faces(), i;
    var vs = new Float64Array(vl.count * 3);
    for (i = 0; i < vl.count; i++) {
      var p = vl.get(i);
      vs[i * 3] = p[0]; vs[i * 3 + 1] = p[1]; vs[i * 3 + 2] = p[2];
    }
    function push(a, b, c) {
      pos.push(vs[a * 3], vs[a * 3 + 1], vs[a * 3 + 2],
               vs[b * 3], vs[b * 3 + 1], vs[b * 3 + 2],
               vs[c * 3], vs[c * 3 + 1], vs[c * 3 + 2]);
    }
    for (i = 0; i < fl.count; i++) {
      var f = fl.get(i);
      push(f[0], f[1], f[2]);
      if (f[3] !== f[2]) push(f[0], f[2], f[3]);
    }
  }

  var objs = doc.objects();
  for (var i = 0; i < objs.count; i++) {
    var g = objs.get(i).geometry();
    if (!g) continue;
    var ot = ev(g.objectType);
    if (rhino.ObjectType.SubD !== undefined && ot === ev(rhino.ObjectType.SubD)) {
      /* subdivide(n) takes the number of levels, whatever the typings
         say -- calling it with none throws */
      if (lev > 0) { try { g.subdivide(lev); } catch (e) { /* cage it is */ } }
      var cn = rhino.Mesh.createFromSubDControlNet(g, false);
      if (cn) { addRhinoMesh(cn); kinds.subd++; }
      continue;
    }
    if (ot === ev(rhino.ObjectType.Mesh)) { addRhinoMesh(g); kinds.mesh++; continue; }
    if (ot === ev(rhino.ObjectType.Brep)) {
      var fs = g.faces();
      for (var f2 = 0; f2 < fs.count; f2++) {
        var rm = fs.get(f2).getMesh(rhino.MeshType.Any);
        if (rm) addRhinoMesh(rm);
      }
      kinds.brep++; continue;
    }
    if (ot === ev(rhino.ObjectType.Extrusion)) {
      var em = g.getMesh ? g.getMesh(rhino.MeshType.Any) : null;
      if (em) { addRhinoMesh(em); kinds.ext++; }
      continue;
    }
    kinds.skip++;
  }
  if (!pos.length) {
    throw new Error("nothing meshable in that .3dm -- for a Brep, save it from Rhino " +
                    "while shaded so the render meshes go in the file");
  }
  var us = ev(doc.settings().modelUnitSystem);
  var scale = { 2: 1, 3: 10, 4: 1000, 8: 25.4, 9: 304.8 }[us];
  if (scale && scale !== 1) for (var j = 0; j < pos.length; j++) pos[j] *= scale;
  var note = [];
  if (kinds.subd) note.push(kinds.subd + " SubD at level " + lev);
  if (kinds.mesh) note.push(kinds.mesh + " mesh");
  if (kinds.brep) note.push(kinds.brep + " brep");
  if (kinds.ext) note.push(kinds.ext + " extrusion");
  ST.note = note.join(", ") + (scale && scale !== 1 ? ", scaled to mm" : "");
  return pos;
}

function loadFile(file) {
  var ext = file.name.split(".").pop().toLowerCase();
  ST.name = file.name.replace(/\.[^.]+$/, "");
  ST.note = "";
  status("reading " + file.name + " ...");
  busy(true, "reading " + file.name);
  var rd = new FileReader();
  rd.onload = function (e) {
    var done = function (pos) {
      try { accept(pos); }
      catch (err) { busy(false); status("ERROR: " + err.message, "err"); }
    };
    try {
      if (ext === "stl") {
        var gg = new T.STLLoader().parse(e.target.result);
        done(Array.from(gg.getAttribute("position").array));
      } else if (ext === "obj") {
        var o = new T.OBJLoader().parse(new TextDecoder().decode(new Uint8Array(e.target.result)));
        var acc = [];
        o.traverse(function (c) {
          if (!c.isMesh) return;
          var p = c.geometry.getAttribute("position"), ix = c.geometry.getIndex();
          c.updateWorldMatrix(true, false);
          var v = new T.Vector3();
          function emit(i) {
            v.fromBufferAttribute(p, i).applyMatrix4(c.matrixWorld);
            acc.push(v.x, v.y, v.z);
          }
          if (ix) for (var i = 0; i < ix.count; i++) emit(ix.getX(i));
          else for (var i2 = 0; i2 < p.count; i2++) emit(i2);
        });
        done(acc);
      } else if (ext === "3dm") {
        busy(true, "starting rhino3dm");
        ensureRhino().then(function (rh) {
          try { done(meshFrom3dm(rh, e.target.result)); }
          catch (err) { busy(false); status("ERROR: " + err.message, "err"); }
        }).catch(function (err) {
          busy(false);
          status("ERROR: rhino3dm would not start -- " + err.message +
                 " (a .3dm needs this page served over http, not opened from disk)", "err");
        });
      } else throw new Error("unsupported file type ." + ext);
    } catch (err) { busy(false); status("ERROR: " + err.message, "err"); }
  };
  rd.readAsArrayBuffer(file);
}

function accept(pos) {
  if (!pos || pos.length < 9) throw new Error("no triangles in that file");
  ST.raw = S.weld(pos);
  ST.res = null; ST.tex = null; ST.field = null;
  ST.fine = null; ST.dist = null; ST.distPre = null; ST.curve = null; ST.curveKey = null;
  orient();
  setView("iso");
  previewWrap();
  $("btnsplit").disabled = false;
  $("btnapply").disabled = true;
  busy(false);
  var open = S.openEdges(ST.model);
  ST.open = open;
  if (open) {
    $("minfo").textContent += " -- NOT CLOSED: " + open + " open edge" + (open === 1 ? "" : "s");
    status("loaded " + ST.name + (ST.note ? " -- " + ST.note : "") +
           ". This model is not a closed solid (" + open + " open edges), so whichever half " +
           "inherits the hole will not be printable until it is capped in Rhino.", "err");
  } else {
    status("loaded " + ST.name + (ST.note ? " -- " + ST.note : "") + " -- closed solid", "ok");
  }
}

/* ------------------------------------------------------------------ */
/* orientation                                                         */
/* ------------------------------------------------------------------ */
/*  A buck arrives wherever it was modelled -- this one sat two and a
    half metres along x with its sole at z=122.  Before anything can
    be drawn on its sides it has to be square to the world: length
    along x with the toe at +x, width along y, sole flat on z=0 and
    centred over the origin.

    Which way is up is read off the model rather than asked for.  A
    shoe bottom is the one broad flat face on the thing, and a flat
    face shows up as a crowd of vertices pressed against one end of
    one axis -- so whichever axis has the biggest crowd is the
    vertical, and the end the crowd is on is the underside.       */
function guessUp(m) {
  var pos = m.pos, idx = m.idx, n = pos.length / 3, i, a;
  var b = S.bbox(pos);
  var lim = [[b.x0, b.x1], [b.y0, b.y1], [b.z0, b.z1]];
  var ext = [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0];
  var longest = ext[0] >= ext[1] ? (ext[0] >= ext[2] ? 0 : 2) : (ext[1] >= ext[2] ? 1 : 2);

  /* how much flat area is pressed against each end of each axis */
  var area = [[0, 0], [0, 0], [0, 0]], total = 0;
  for (i = 0; i < idx.length; i += 3) {
    var p = idx[i] * 3, q = idx[i + 1] * 3, r = idx[i + 2] * 3;
    var ux = pos[q] - pos[p], uy = pos[q + 1] - pos[p + 1], uz = pos[q + 2] - pos[p + 2];
    var vx = pos[r] - pos[p], vy = pos[r + 1] - pos[p + 1], vz = pos[r + 2] - pos[p + 2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var len = Math.hypot(nx, ny, nz); if (len <= 0) continue;
    var ar = len / 2; total += ar;
    var nu = [nx / len, ny / len, nz / len];
    var cen = [(pos[p] + pos[q] + pos[r]) / 3,
               (pos[p + 1] + pos[q + 1] + pos[r + 1]) / 3,
               (pos[p + 2] + pos[q + 2] + pos[r + 2]) / 3];
    for (a = 0; a < 3; a++) {
      if (ext[a] <= 0) continue;
      if (nu[a] < -0.86 && cen[a] < lim[a][0] + ext[a] * 0.09) area[a][0] += ar;
      if (nu[a] >  0.86 && cen[a] > lim[a][1] - ext[a] * 0.09) area[a][1] += ar;
    }
  }
  /* and how many vertices are, which catches a sole with a little
     toe spring on it that the normals test would miss */
  var crowd = [[0, 0], [0, 0], [0, 0]];
  for (i = 0; i < n; i++) for (a = 0; a < 3; a++) {
    if (ext[a] <= 0) continue;
    if (pos[i * 3 + a] < lim[a][0] + ext[a] * 0.03) crowd[a][0]++;
    if (pos[i * 3 + a] > lim[a][1] - ext[a] * 0.03) crowd[a][1]++;
  }

  var best = { score: -1, axis: longest === 2 ? 1 : 2, flip: false };
  for (a = 0; a < 3; a++) {
    /* a shoe is never taller than it is long, so the long axis is
       never the vertical -- that alone settles most files */
    if (a === longest || ext[a] <= 0) continue;
    for (var s = 0; s < 2; s++) {
      var sc = (total ? area[a][s] / total : 0) + 0.6 * crowd[a][s] / n;
      if (sc > best.score) best = { score: sc, axis: a, flip: s === 1 };
    }
  }
  return best;
}

var FLIP = { x: false, y: false, z: false };

function orient() {
  var pos = ST.raw.pos, i;
  var upSel = $("upaxis").value, lenSel = $("lenaxis").value;
  var up = (upSel === "z") ? { axis: 2, flip: false }
         : (upSel === "y") ? { axis: 1, flip: false }
         : guessUp(ST.raw);
  var rest = [0, 1, 2].filter(function (a) { return a !== up.axis; });
  var b0 = S.bbox(pos), ext = [b0.x1 - b0.x0, b0.y1 - b0.y0, b0.z1 - b0.z0];
  var lenAxis;
  if (lenSel === "x") lenAxis = 0; else if (lenSel === "y") lenAxis = 1;
  else lenAxis = ext[rest[0]] >= ext[rest[1]] ? rest[0] : rest[1];
  if (lenAxis === up.axis) lenAxis = rest[0];
  var widAxis = rest[0] === lenAxis ? rest[1] : rest[0];

  /* map: new x <- lenAxis, new y <- widAxis, new z <- up.axis */
  var src = [lenAxis, widAxis, up.axis];
  var sgn = [1, 1, up.flip ? -1 : 1];

  var n = pos.length / 3, out = new Array(pos.length);
  function bake() {
    for (var k = 0; k < n; k++) for (var a = 0; a < 3; a++)
      out[k * 3 + a] = pos[k * 3 + src[a]] * sgn[a];
  }
  bake();

  /*  Toe or heel first?  The toe end of a last is the low one -- the
      ankle is all the height there is -- so the shallower end goes to
      +x, which is where the Toe view looks from.                   */
  var bb = S.bbox(out), L = bb.x1 - bb.x0;
  var frontMax = -Infinity, backMax = -Infinity;
  for (i = 0; i < n; i++) {
    var x = out[i * 3], z = out[i * 3 + 2];
    if (x > bb.x1 - L * 0.15) { if (z > frontMax) frontMax = z; }
    if (x < bb.x0 + L * 0.15) { if (z > backMax) backMax = z; }
  }
  if (frontMax > backMax) sgn[0] *= -1;
  if (FLIP.x) sgn[0] *= -1;
  if (FLIP.y) sgn[1] *= -1;
  if (FLIP.z) sgn[2] *= -1;
  bake();

  /* sit it on the bed, centred */
  bb = S.bbox(out);
  var cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2, cz = bb.z0;
  for (i = 0; i < n; i++) { out[i * 3] -= cx; out[i * 3 + 1] -= cy; out[i * 3 + 2] -= cz; }

  /* a mirror flips the winding; put it back or every normal points in */
  var m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (i = 0; i < 3; i++) m[i][src[i]] = sgn[i];
  var det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
          - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
          + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  var idx = ST.raw.idx.slice();
  if (det < 0) for (i = 0; i < idx.length; i += 3) { var t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  ST.det = det;
  ST.model = { pos: out, idx: idx };
  ST.box = S.bbox(out);

  ST.fine = null; ST.dist = null; ST.distPre = null; ST.curve = null; ST.curveKey = null;
  grid.scale.setScalar(Math.max(1, modelSpan() / 300));
  var R = modelSpan() * 0.85, mid = modelMid();
  key.position.set(mid.x + R * 0.7, mid.y - R * 1.1, mid.z + R * 1.5);
  key.target.position.copy(mid); key.target.updateMatrixWorld();
  var sc = key.shadow.camera;
  sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R;
  sc.near = 0.5; sc.far = R * 6; sc.updateProjectionMatrix();
  showModel();
  var b = ST.box;
  $("minfo").textContent =
    (b.x1 - b.x0).toFixed(1) + " x " + (b.y1 - b.y0).toFixed(1) + " x " + (b.z1 - b.z0).toFixed(1) +
    " mm, " + (ST.model.idx.length / 3).toLocaleString() + " triangles" +
    (ST.note ? " (" + ST.note + ")" : "");
}

function showModel() {
  clear(gRoot);
  if (ST.model) gRoot.add(meshOf(ST.model, MAT.model));
  applyWire();
}

/* ------------------------------------------------------------------ */
/* the wrap: how far the sole climbs                                   */
/* ------------------------------------------------------------------ */
/*  One number decides the whole cut.  Every vertex on the underside
    is distance zero; the distance runs up and outwards over the
    mesh from there, and the sole is everything closer than the wrap.
    Because the distance is measured along the surface, the bite line
    comes out the same height up the shoe all the way round rather
    than riding up wherever the flank happens to be shallow.

    That measurement is made on a refined copy and then thrown away.
    What survives is one closed curve.                            */

function wrapField() {
  var pre = +$("prelen").value;
  if (ST.dist && ST.distPre === pre) return;
  ST.fine = S.refineTo(ST.model, pre, null,
                       { passes: 7, maxTris: 700000, normals: Array.from(S.normals(ST.model)) });
  ST.dist = S.smoothField(ST.fine, S.surfaceDistance(ST.fine, S.underside(ST.fine)), 6, 0.6);
  ST.distPre = pre;
  ST.curve = null; ST.curveKey = null;
}

/*  The bite line, walked off the triangles and then faired.  The
    walked version is a zigzag and nothing is ever cut with it --
    it is the data a closed degree-3 B-spline is fitted to, and the
    spline is what the shoe meets.  Fewer control points, fairer
    line.                                                         */
function biteCurve() {
  if (!ST.model) return null;
  wrapField();
  var key = $("wrap").value + "/" + $("linepts").value + "/" + ST.distPre;
  if (ST.curveKey === key) return ST.curve;
  ST.curveKey = key; ST.curve = null;
  var r = S.isoLoops(ST.fine, ST.dist, +$("wrap").value);
  if (!r.loops.length) return null;
  /* a sliver somewhere is not the sole line; the long ring is */
  var best = r.loops[0], i;
  for (i = 1; i < r.loops.length; i++) if (r.loops[i].length > best.length) best = r.loops[i];
  var f = S.fairLoop(r.pts, best, +$("linepts").value, 1200);
  if (!f) return null;
  ST.curve = { poly: f.poly, ctrl: f.ctrl, rings: r.loops.length, raw: best.length };
  return ST.curve;
}

/*  And the surface the shoe is actually cut with: the faired curve
    burnt into a plan grid and the inside relaxed up to meet it.
    The cut is then a sign test against a height -- smooth by
    construction, because the thing being tested against is smooth.
    The same surface caps the sole, so the seam and the cap agree. */
function cutSurface() {
  var c = biteCurve();
  if (!c) return null;
  if (ST.field && ST.fieldKey === ST.curveKey) return ST.field;
  var n = c.poly.length / 3, loop = new Array(n), i;
  for (i = 0; i < n; i++) loop[i] = i;
  ST.field = S.LoopField(c.poly, [loop], ST.box);
  ST.fieldKey = ST.curveKey;
  return ST.field;
}

function previewWrap() {
  clear(gCurve); clear(gSrf);
  if (!ST.model) return;
  var c = biteCurve();
  if (!c) { $("wrapinfo").textContent = "No bite line at this wrap."; return; }
  var pts = [], i;
  for (i = 0; i < c.poly.length / 3; i++) {
    pts.push(new T.Vector3(c.poly[i * 3], c.poly[i * 3 + 1], c.poly[i * 3 + 2]));
  }
  var g = new T.BufferGeometry().setFromPoints(pts);
  gCurve.add(new T.LineLoop(g, new T.LineBasicMaterial({
    color: 0x111111, depthTest: false, transparent: true, opacity: 0.9
  })));
  updateWrapInfo(c);
}

function updateWrapInfo(c) {
  var lo = Infinity, hi = -Infinity, len = 0, i, n = c.poly.length / 3;
  for (i = 0; i < n; i++) {
    var z = c.poly[i * 3 + 2];
    if (z < lo) lo = z;
    if (z > hi) hi = z;
    var j = (i + 1) % n;
    len += Math.hypot(c.poly[j * 3] - c.poly[i * 3],
                      c.poly[j * 3 + 1] - c.poly[i * 3 + 1],
                      c.poly[j * 3 + 2] - c.poly[i * 3 + 2]);
  }
  $("wrapinfo").textContent =
    "Bite line sits " + lo.toFixed(1) + " to " + hi.toFixed(1) + " mm off the bed, " +
    len.toFixed(0) + " mm round, on " + $("linepts").value +
    " control points. Measured along the shoe, not up it, so it holds its height round the toe." +
    (c.rings > 1 ? " (" + c.rings + " rings found; the longest was taken.)" : "");
}

/* ------------------------------------------------------------------ */
/* split                                                               */
/* ------------------------------------------------------------------ */
/*  The model is cut as it came off the SubD, not as a dense mesh.
    Only the ribbon of triangles the curve actually passes through is
    refined, and only enough that the cut reads as a curve rather
    than a chain of chords; everywhere else keeps the handful of
    faces the cage gave it.  That is the whole reason the halves come
    out at a few thousand triangles instead of seventy.          */
function doSplit() {
  if (!ST.model) return;
  busy(true, "splitting");
  setTimeout(function () {
    try {
      var t0 = performance.now(), i;
      var F = cutSurface();
      if (!F) throw new Error("the wrap never meets the shoe -- try a different wrap");
      var cut = +$("cutlen").value, l2 = cut * cut;

      /*  An edge is halved when it is still too long AND the curve
          either runs through it or passes within its own length.
          Tying the band to the edge rather than to a fixed figure
          is what keeps this cheap: the strip being refined halves
          in width every pass, so the mesh grades from the cage
          down to the cut over three or four rings of triangles
          instead of a wide apron of them.                     */
      function g(pos, k) { return pos[k * 3 + 2] - F.at(pos[k * 3], pos[k * 3 + 1]); }
      var nrm = Array.from(S.normals(ST.model));
      var fine = S.refine(ST.model, null, {
        passes: 9, maxTris: 600000, normals: nrm,
        markAll: function (ea, eb, n, pos, flags) {
          for (var j = 0; j < n; j++) {
            var a = ea[j], b = eb[j];
            var dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1],
                dz = pos[a * 3 + 2] - pos[b * 3 + 2];
            var len2 = dx * dx + dy * dy + dz * dz;
            if (len2 <= l2) continue;
            var ga = g(pos, a), gb = g(pos, b);
            if (ga * gb < 0) { flags[j] = 1; continue; }     /* the curve runs through it */
            var mn = Math.min(Math.abs(ga), Math.abs(gb));
            if (mn * mn < len2) flags[j] = 1;                /* or within its own length */
          }
        }
      });

      var n = fine.pos.length / 3, d = new Float64Array(n);
      for (i = 0; i < n; i++) d[i] = g(fine.pos, i);
      var r = S.split(fine, d, { capEdge: +$("capdet").value, capField: F, normals: nrm });
      if (!r.loops.length) throw new Error("the wrap never meets the shoe -- try a different wrap");

      /*  Two readings of the sole, taken now while it is still
          light: how far every point is from the seam, which is what
          the tread fades out against, and how far it has climbed
          from the underside, which is what the tread is laid out
          on.  Both are carried through the texture refine rather
          than measured again on half a million vertices.      */
      r.seam  = Array.from(S.surfaceDistance(r.lower, r.lowerSeam));
      r.climb = Array.from(S.surfaceDistance(r.lower, S.underside(r.lower)));

      ST.res = r; ST.tex = null;
      showParts(r);
      $("btnapply").disabled = false;
      $("splitinfo").textContent =
        "sole " + (r.lower.idx.length / 3).toLocaleString() + " tris, upper " +
        (r.upper.idx.length / 3).toLocaleString() + " tris, " + r.loops.length +
        " seam loop" + (r.loops.length === 1 ? "" : "s") + " -- cut mesh " +
        (fine.idx.length / 3).toLocaleString() + " tris, from " +
        (ST.model.idx.length / 3).toLocaleString();
      status("split in " + Math.round(performance.now() - t0) + " ms", "ok");
    } catch (err) {
      status("ERROR: " + err.message, "err");
      if (window.console) console.error(err);
    }
    busy(false);
  }, 20);
}

function showParts(r) {
  clear(gRoot);
  var e = +$("explode").value;
  var up = meshOf(r.upper, MAT.upper), so = meshOf(r.lower, MAT.sole);
  up.position.z = e;
  if (ST.part !== "sole") gRoot.add(up);
  if (ST.part !== "upper") gRoot.add(so);
  applyWire();
}

/* ------------------------------------------------------------------ */
/* tread                                                               */
/* ------------------------------------------------------------------ */
/*  The sole is the only thing textured.  The upper is left as the
    shoe was designed, which is the point: a tread is a functional
    face and a shoe is not improved by covering the rest of it.

    Two things make the tread wrap rather than stop at the silhouette.

    The first is where it is allowed to act.  It is not gated on the
    surface facing down any more -- it runs over the whole outer
    shell of the sole and is faded out by distance from the seam,
    measured along the surface.  So it is full strength underfoot,
    thinning as it climbs, and exactly nothing by the time it
    reaches the cut.  Nothing has to line up at the seam because
    nothing is happening at the seam.

    The second is how it is laid out.  A pattern read straight off
    the plan position smears into stripes the moment the surface
    turns vertical -- the projection runs out of room.  So the
    surface is unrolled first: each point is pushed outward in plan
    by how far it has climbed from the underside, which is flat on
    the bottom and opens the walls out like a flattened pattern.
    Cells stay their own size all the way round.               */

function treadParams() {
  return {
    scale: +$("tscale").value, depth: +$("tdepth").value,
    angle: +$("tangle").value * Math.PI / 180,
    sharp: +$("tsharp").value, gap: +$("tgap").value, det: +$("tdet").value,
    edge: +$("tedge").value,
    fade: +$("tfade").value, pat: $("tpat").value
  };
}

/* the unroll: flat underfoot, opening out as the wall climbs */
function unroll(climb) {
  return function (x, y, z, nx, ny, nz, i) {
    var h = Math.hypot(nx, ny), c = climb[i] || 0;
    if (h > 1e-6 && c > 0) { x += nx / h * c; y += ny / h * c; }
    return [x, y];
  };
}

/*  One gate, asked twice.
    ----------------------
    The tread used to be refined over one region and displaced over
    another: the refine stopped at the far side of the wrap, the
    displace did not, so anything the two disagreed about got a
    full-depth pattern cut into cage-sized triangles.  That is what
    the flat spots were -- not missing tread, but tread with nothing
    under it fine enough to hold a shape.

    So there is one weight now and both steps read it.  Nothing is
    displaced that was not refined, and nothing is refined that will
    not be displaced.                                            */

/*  The tread is built in a function of its own rather than inside
    the handler, and that is not only tidiness: a few hundred
    thousand edges get tested in here, and doing it down inside a
    deeply nested closure, reaching up through the whole module for
    every lookup, measured four times slower than doing it in a
    plain function that has its own variables to hand.         */
function buildTread(res, tp) {
  var seam = res.seam.slice(), climb = res.climb.slice();
  var nrm = Array.from(res.lower.nrm || S.normals(res.lower));
  var pat = S.TREADS[tp.pat].f, co = unroll(climb);
  var fadeOver = tp.fade > 0 ? tp.fade : 1e-6;

  /*  Cached per vertex: an interior vertex is an end of about six
      edges, and the pattern would otherwise be evaluated six times
      over for each of them on every pass.                     */
  var hc = [], gc = [];
  function hAt(k, pos) {
    var v = hc[k];
    if (v !== undefined) return v;
    var ab = co(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2],
                nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2], k);
    v = pat(ab[0], ab[1], tp);
    hc[k] = v;
    return v;
  }
  function gAt(k) {
    var v = gc[k];
    if (v !== undefined) return v;
    v = S.smoothstep(0, fadeOver, seam[k] || 0);
    /* the cap faces up and away from the ground; it is a glue face,
       not a wearing one, and gets nothing */
    if (v > 0) v *= S.smoothstep(-0.55, -0.08, -nrm[k * 3 + 2]);
    gc[k] = v;
    return v;
  }

  /*  Two limits, and they do different jobs.  `det` is how often
      the pattern is sampled at all: too coarse and whole lugs fall
      between the samples and simply are not there.  `edge` is how
      finely the step at a lug wall is resolved, and since a
      displacement can only be as sharp as the triangles carrying
      it, that is the number that decides whether a lug has an edge
      or a ramp.  Only the walls are taken down to it -- the tops
      and the valleys stay as coarse as the sampling allows.   */
  var coarse = Math.min(tp.det, tp.scale / 5); coarse = coarse * coarse;
  var floor = tp.edge * tp.edge;

  var fine = S.refine(res.lower, null, {
    passes: 9, maxTris: 900000, normals: nrm,
    markAll: function (ea, eb, n, pos, flags) {
      for (var j = 0; j < n; j++) {
        var a = ea[j], b = eb[j];
        if (gAt(a) < 0.01 && gAt(b) < 0.01) continue;
        var dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1],
            dz = pos[a * 3 + 2] - pos[b * 3 + 2];
        var d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= floor) continue;                        /* fine enough for anything */
        if (d2 > coarse) { flags[j] = 1; continue; }      /* still plainly too coarse */
        if (Math.abs(hAt(a, pos) - hAt(b, pos)) > 0.22) flags[j] = 1;   /* a wall */
      }
    },
    onNew: function (k, a, b) {
      seam[k] = (seam[a] + seam[b]) / 2;
      climb[k] = (climb[a] + climb[b]) / 2;
    }
  });

  return S.displace(fine, [{
    pattern: pat, params: tp, depth: tp.depth, dir: "normal", coord: co,
    weight: function (x, y, z, nx, ny, nz, k) { return gAt(k); }
  }], { normals: nrm });
}

function doTexture() {
  if (!ST.res) return;
  busy(true, "texturing");
  setTimeout(function () {
    try {
      var t0 = performance.now();
      var tp = treadParams();
      /*  Let the last one go before building the next.  A textured
          sole is tens of megabytes of plain arrays, and holding the
          old one live while the new one grows roughly doubles what
          the collector has to walk through.                    */
      ST.tex = null; clear(gRoot);
      var out = { lower: ST.res.lower, upper: ST.res.upper };
      if (tp.depth > 0 && tp.pat !== "none") out.lower = buildTread(ST.res, tp);
      ST.tex = out;
      showParts(out);
      status("textured in " + Math.round(performance.now() - t0) + " ms -- sole " +
        (out.lower.idx.length / 3).toLocaleString() + " tris, upper " +
        (out.upper.idx.length / 3).toLocaleString() + " tris (untouched)", "ok");
    } catch (err) {
      status("ERROR: " + err.message, "err");
      if (window.console) console.error(err);
    }
    busy(false);
  }, 20);
}

/* ------------------------------------------------------------------ */
/* export                                                              */
/* ------------------------------------------------------------------ */
function save(buf, fname, type) {
  var blob = new Blob([buf], { type: type || "application/octet-stream" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = fname;
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
}
function current() { return ST.tex || ST.res; }

function exportPart(which) {
  var c = current();
  if (!c) { status("split the model first", "err"); return; }
  var m = which === "sole" ? c.lower : c.upper;
  save(S.stl([m], ST.name + "-" + which), ST.name + "-" + which + ".stl");
  var open = S.openEdges(m);
  status("saved " + ST.name + "-" + which + ".stl, " + (m.idx.length / 3).toLocaleString() +
         " triangles" + (open ? " -- WARNING: " + open + " open edges, inherited from the model" : ", closed"),
         open ? "err" : "ok");
}

function saveSession() {
  var o = {
    v: 4, name: ST.name, wrap: +$("wrap").value, linepts: +$("linepts").value,
    tread: treadParams(),
    split: { cut: +$("cutlen").value, pre: +$("prelen").value, cap: +$("capdet").value },
    subd: +$("subdlev").value
  };
  save(JSON.stringify(o, null, 2), ST.name + "-sole.json", "application/json");
  status("session saved", "ok");
}
function loadSession(file) {
  var rd = new FileReader();
  rd.onload = function (e) {
    try {
      var o = JSON.parse(e.target.result);
      if (o.wrap !== undefined) $("wrap").value = o.wrap;
      if (o.linepts !== undefined) $("linepts").value = o.linepts;
      if (o.tread) {
        var t = o.tread;
        $("tpat").value = t.pat; $("tscale").value = t.scale; $("tdepth").value = t.depth;
        $("tangle").value = Math.round(t.angle * 180 / Math.PI); $("tsharp").value = t.sharp;
        $("tgap").value = t.gap; $("tdet").value = t.det;
        if (t.edge !== undefined) $("tedge").value = t.edge;
        if (t.fade !== undefined) $("tfade").value = t.fade;
      }
      if (o.split) {
        if (o.split.pre !== undefined) $("prelen").value = o.split.pre;
        if (o.split.cut !== undefined) $("cutlen").value = o.split.cut;
        $("capdet").value = o.split.cap;
      }
      if (o.subd !== undefined) $("subdlev").value = o.subd;
      syncVals(); treadNote(); previewWrap();
      status("session loaded -- split again to rebuild", "ok");
    } catch (err) { status("ERROR: " + err.message, "err"); }
  };
  rd.readAsText(file);
}
/* ------------------------------------------------------------------ */
/* wiring                                                              */
/* ------------------------------------------------------------------ */
function applyWire() {
  var on = $("wire").checked;
  gRoot.traverse(function (c) { if (c.material) c.material.wireframe = on; });
}

function fillPatterns() {
  var tp = $("tpat");
  Object.keys(S.TREADS).forEach(function (k) {
    var o = document.createElement("option");
    o.value = k; o.textContent = S.TREADS[k].label; tp.appendChild(o);
  });
  tp.value = "lugs";
}

var VALFMT = {
  tsharp: 2, tgap: 2,
  tdepth: 1, tdet: 1, prelen: 1, cutlen: 1, capdet: 1, wrap: 1,
  tscale: 1, tfade: 1, tedge: 2
};
/*  The fade is measured from the cut downwards, so a fade longer
    than the wrap means the tread is still on its way up when it
    runs out of sidewall -- it never reaches full depth anywhere on
    the wall.  Worth saying out loud, since the two sliders live in
    different panels.                                            */
function treadNote() {
  var w = +$("wrap").value, f = +$("tfade").value, el = $("tfadeinfo");
  if (!el) return;
  if (f <= 0) { el.textContent = "No fade: the tread stops dead at the cut."; el.className = "note"; return; }
  if (f >= w) {
    el.textContent = "Fade " + f.toFixed(1) + " mm is longer than the " + w.toFixed(1) +
      " mm wrap, so the tread is still fading where the sidewall ends and never reaches full depth on it. Shorten it, or let the sole climb further.";
    el.className = "note warn";
    return;
  }
  el.textContent = "Full depth for the first " + (w - f).toFixed(1) +
    " mm up the wall, then out over the last " + f.toFixed(1) + " mm.";
  el.className = "note";
}

function syncVals() {
  Array.prototype.forEach.call(document.querySelectorAll('input[type=range]'), function (r) {
    var v = $(r.id + "V"); if (!v) return;
    var d = VALFMT[r.id], n = +r.value;
    if (d === 2) v.textContent = n.toFixed(2).replace(/^0/, "");
    else if (d === 1) v.textContent = n.toFixed(1);
    else v.textContent = String(n);
  });
}

function bindRanges() {
  Array.prototype.forEach.call(document.querySelectorAll('input[type=range]'), function (r) {
    r.addEventListener("input", function () {
      syncVals();
      if (r.id === "explode" && current()) showParts(current());
      if (r.id === "wrap" || r.id === "tfade") treadNote();
      if ((r.id === "wrap" || r.id === "linepts" || r.id === "prelen") && ST.model) previewWrap();
    });
  });
}

fillPatterns();
bindRanges();
syncVals();
treadNote();

$("filein").addEventListener("change", function (e) { if (e.target.files[0]) loadFile(e.target.files[0]); });
$("jsonin").addEventListener("change", function (e) { if (e.target.files[0]) loadSession(e.target.files[0]); });
$("loadjson").onclick = function () { $("jsonin").click(); };
$("savejson").onclick = saveSession;
$("btnsplit").onclick = doSplit;
$("btnapply").onclick = doTexture;
$("exsole").onclick = function () { exportPart("sole"); };
$("exupper").onclick = function () { exportPart("upper"); };
$("showsrf").onchange = function () {
  gCurve.visible = $("showsrf").checked;
};
$("wire").onchange = applyWire;
$("grid").onchange = function () { gridOn = $("grid").checked; };
$("shadow").onchange = function () { shadowOn = $("shadow").checked; renderer.shadowMap.enabled = shadowOn; renderer.shadowMap.needsUpdate = true; };
["upaxis", "lenaxis"].forEach(function (id) {
  $(id).onchange = function () { if (ST.raw) { orient(); previewWrap(); } };
});
$("flipx").onclick = function () { FLIP.x = !FLIP.x; if (ST.raw) { orient(); previewWrap(); } };
$("flipy").onclick = function () { FLIP.y = !FLIP.y; if (ST.raw) { orient(); previewWrap(); } };
$("flipz").onclick = function () { FLIP.z = !FLIP.z; if (ST.raw) { orient(); previewWrap(); } };
$("subdlev").addEventListener("change", function () {
  if (ST.raw) status("SubD level changed -- reopen the .3dm to rebuild at level " + $("subdlev").value);
});

Array.prototype.forEach.call(document.querySelectorAll("#views button"), function (b) {
  b.onclick = function () { setView(b.dataset.v); };
});
Array.prototype.forEach.call(document.querySelectorAll("#parts button"), function (b) {
  b.onclick = function () {
    ST.part = b.dataset.p;
    Array.prototype.forEach.call(document.querySelectorAll("#parts button"), function (o) {
      o.className = o.dataset.p === ST.part ? "on" : "";
    });
    if (current()) showParts(current()); else showModel();
  };
});

/* drag and drop */
["dragenter", "dragover"].forEach(function (t) {
  host.addEventListener(t, function (e) { e.preventDefault(); $("drop").className = "on"; });
});
["dragleave", "drop"].forEach(function (t) {
  host.addEventListener(t, function (e) { e.preventDefault(); $("drop").className = ""; });
});
host.addEventListener("drop", function (e) {
  if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
});

/* a readout of where the part stands, bottom left */
setInterval(function () {
  if (!ST.box) { $("hud").textContent = ""; return; }
  var b = ST.box;
  var lines = [
    "L " + (b.x1 - b.x0).toFixed(1) + "  W " + (b.y1 - b.y0).toFixed(1) + "  H " + (b.z1 - b.z0).toFixed(1) + " mm"
  ];
  if (ST.dist) lines.push("wrap " + (+$("wrap").value).toFixed(1) + " mm");
  $("hud").innerHTML = lines.join("<br>");
}, 250);

window.SOLE_APP = { ST: ST, scene: scene, split: doSplit, texture: doTexture,
                   setView: setView, refresh: previewWrap,
                   field: function () { return ST.field; },
                   camera: function () { return cam; },
                   controls: function () { return controls; },
                   /* put the eye somewhere specific, in model radii */
                   look: function (dx, dy, dz, dist) {
                     var mid = modelMid(), D = modelSpan() * (dist === undefined ? 1.1 : dist);
                     var l = Math.hypot(dx, dy, dz) || 1;
                     cam.position.set(mid.x + dx / l * D, mid.y + dy / l * D, mid.z + dz / l * D);
                     controls.target.copy(mid); cam.lookAt(mid); controls.update();
                   } };

resize();
setView("iso");
status("Open a .3dm, .stl or .obj to start. A Rhino SubD comes in as its cage and is subdivided here.");

})();
