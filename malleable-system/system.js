/* ── THE SYSTEM GRAMMAR ───────────────────────────────────────────
   Every number in this file was measured off System.3dm, the set of
   primitives the designer drew in Rhino. Nothing here was chosen to
   be tidy. Where a figure looks arbitrary it is because a real panel
   in that file is that size, and the generator's job is to stay in
   his language rather than invent a neater one.

   The one rule the whole system hangs on: THE MODULE IS THE SHEET
   DIVIDED. A 48 in sheet less two panel thicknesses is 46.5 in, and
   46.5 is four modules of 11.625. Nothing is rounded to make that
   true - it already is.

   The second rule: parts are SHAPED PANELS, not boxes. A panel is a
   closed outline sketched in its own plane and extruded by the sheet
   thickness. That is what lets a back rake at 10 degrees and a chair
   side be a five-corner wedge. The old chassis builders in the page
   could only emit axis-aligned boxes, which is why the chair they
   made had an upright back and said so in its own warning.
   ──────────────────────────────────────────────────────────────── */
(function (root) {
'use strict';

const inch = v => v * 25.4;
const deg  = d => d * Math.PI / 180;

const G = {
  /* the sheet and what it divides into */
  T:        inch(0.75),      // one thickness, everywhere, no exceptions
  SHEET_W:  inch(48),
  SHEET_L:  inch(96),
  MOD_H:    inch(11.625),    // horizontal module, centre to centre
  MOD_V:    inch(6),         // vertical module
  BASE:     inch(1.25),      // the plinth every casework piece stands on
  DEPTH:    inch(12),        // casework depth
  CASE_W4:  inch(46.5),      // four modules = a sheet less two thicknesses

  /* the angles that make it his and not anyone's */
  RAKE:       deg(10),       // chair and lounge backs
  SEAT_SLOPE: deg(4),        // dining seat, falling to the rear
  ARM_SLOPE:  deg(6.3),      // lounge arms
  BLADE_PLAN: deg(45),       // coffee table leg blades, turned in plan

  /* heights, all measured, all inside the ergonomic ranges */
  SEAT_DINING:  inch(18.12), // at the FRONT edge; it falls to the rear
  SEAT_LOUNGE:  inch(16.50),
  TABLE:        inch(30),
  COFFEE:       inch(18),
  BEDSIDE:      inch(25.25),
  CONSOLE:      inch(20),
  ARM_OVER:     inch(7),     // lounge arm above the seat
  TRESTLE_CLEAR: inch(3),    // leg held in from every table edge

  /* the dining chair, as corrected and signed off */
  SEAT_DEPTH:   inch(16),
  BACK_STANDOFF: inch(0.5),  // seat stops short of the back: no pocketing pass
  BACK_OVER_POST: inch(0.62),// back stands proud of the post tip
  POST_LEAN:    deg(6.7),    // the side's rear edge, leaning forward going up
  CHAIR_W:      inch(18),
  HIP:          deg(96)      // 90 + rake - slope. Falls out; never set.
};

/* ── shaped panels ────────────────────────────────────────────────
   A panel is an outline in its own plane plus a frame. This is the
   same representation the Rhino import uses, so a part can go out to
   a cut file, a mesh and a .3dm without ever being approximated by
   its bounding box. */

function panel(name, outline, frame, opts){
  const o = Object.assign({
    name, outline, kind:'carcass', mat:'18', qty:1,
    o:frame.o, u:frame.u, v:frame.v, n:frame.n, t:G.T, ops:[]
  }, opts || {});
  const bb = bounds(outline);
  o.cutL = Math.ceil(bb.w); o.cutW = Math.ceil(bb.h);
  return o;
}

function bounds(ol){
  const xs = ol.map(p => p[0]), ys = ol.map(p => p[1]);
  return { x0:Math.min(...xs), y0:Math.min(...ys),
           w:Math.max(...xs)-Math.min(...xs), h:Math.max(...ys)-Math.min(...ys) };
}

/* a frame from an origin and two in-plane directions */
function frame(o, u, v){
  const n = cross(u, v);
  return { o, u:unit(u), v:unit(v), n:unit(n) };
}
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit  = a => { const m = Math.hypot(...a); return [a[0]/m, a[1]/m, a[2]/m]; };
const world = (p, uu, vv, t) =>
  [0,1,2].map(c => p.o[c] + p.u[c]*uu + p.v[c]*vv + p.n[c]*(t||0));

/* every world point of a panel's solid - what the checker and the
   mesh both want */
function solid(p){
  const out = [];
  for(const [uu,vv] of p.outline){ out.push(world(p,uu,vv,0)); out.push(world(p,uu,vv,p.t)); }
  return out;
}

/* ear clipping: the chair side is a five-corner wedge and it is not
   convex, so a triangle fan is wrong */
function triangulate(ol){
  const n = ol.length, idx = [...Array(n).keys()], tri = [];
  const ar = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
  let wind = 0;
  for(let i=0;i<n;i++){ const a=ol[i], b=ol[(i+1)%n]; wind += (b[0]-a[0])*(b[1]+a[1]); }
  if(wind > 0) idx.reverse();
  let guard = 0;
  while(idx.length > 3 && guard++ < 999){
    let cut = false;
    for(let i=0;i<idx.length;i++){
      const a = ol[idx[(i-1+idx.length)%idx.length]], b = ol[idx[i]], c = ol[idx[(i+1)%idx.length]];
      if(ar(a,b,c) <= 0) continue;                       // reflex
      let clean = true;
      for(const j of idx){
        const p = ol[j];
        if(p===a||p===b||p===c) continue;
        if(ar(a,b,p)>=0 && ar(b,c,p)>=0 && ar(c,a,p)>=0){ clean = false; break; }
      }
      if(!clean) continue;
      tri.push([idx[(i-1+idx.length)%idx.length], idx[i], idx[(i+1)%idx.length]]);
      idx.splice(i,1); cut = true; break;
    }
    if(!cut) break;
  }
  if(idx.length === 3) tri.push([idx[0], idx[1], idx[2]]);
  return tri;
}

root.SYSTEM = { G, inch, deg, panel, frame, world, solid, bounds, triangulate, cross, unit };

/* ── THE DINING CHAIR ─────────────────────────────────────────────
   Four panels, and every figure below is derived, not typed. Give it
   a seat height and a back length and the rest follows:

     the bearing edge leaves the front post at the seat height less
     one thickness and falls to the rear at the seat slope;
     the back's rear face is a plane leaning back at the rake, set so
     the seat stops one standoff short of the back's front face;
     THE CRADLE IS WHERE THOSE TWO MEET - which is the whole trick of
     his chair, and the thing that broke twice when it was moved by
     hand instead of solved;
     the post's front edge IS the back's plane, so the back lies flat
     on both posts for its whole length;
     the rear edge leans forward at the post lean, and where it hits
     the floor is the chair's footprint.

   The back is wider than the frame. The sides sit in from its ends,
   so the back reads as a single board laid across two posts rather
   than as the side of a box. That is his, and it is the detail that
   makes the chair look like a chair and not like casework. */

function chair(S){
  S = S || {};
  const T = G.T;
  const seatTop  = S.seat   || G.SEAT_DINING;          // at the FRONT edge
  const backLen  = S.backLen|| inch(29.43);
  const backW    = S.width  || G.CHAIR_W;
  const clear    = S.clear  || inch(13.25);            // between the sides
  const depth    = S.depth  || G.SEAT_DEPTH;
  const rake = G.RAKE, slope = G.SEAT_SLOPE, stand = G.BACK_STANDOFF;

  const tr = Math.tan(rake), ts = Math.tan(slope);
  const bearing = y => (seatTop - T) - y*ts;           // the seat's bearing edge
  const seatRearY = depth, seatRearZ = bearing(depth);

  /* set the back so the seat stops one standoff short of its front face */
  const yb0 = seatRearY + stand + T/Math.cos(rake) - seatRearZ*tr;
  const backRear = z => yb0 + z*tr;

  /* the cradle: bearing edge meets the back's rear face */
  const cy = (yb0 + (seatTop - T)*tr) / (1 + ts*tr);
  const cz = bearing(cy);

  const backTopZ = backLen*Math.cos(rake);
  const backTop  = backTopZ + T*Math.sin(rake);
  const postZ = backTop - G.BACK_OVER_POST;
  const postY = backRear(postZ);
  const rearFootY = postY + postZ*Math.tan(G.POST_LEAN);

  const side = [[0,0], [0, seatTop - T], [cy, cz], [postY, postZ], [rearFootY, 0]];

  const parts = [], x0 = -clear/2 - T, x1 = clear/2;
  for(const x of [x0, x1])
    parts.push(panel('Chair side', side, frame([x,0,0], [0,1,0], [0,0,1]),
      { kind:'carcass', note:'five-corner wedge; its front edge above the cradle is the back\'s own plane' }));

  parts.push(panel('Chair back', [[0,0],[backW,0],[backW,backLen],[0,backLen]],
    frame([-backW/2, yb0, 0], [1,0,0], [0, Math.sin(rake), Math.cos(rake)]),
    { kind:'back', note:'raked ' + (rake*180/Math.PI).toFixed(0) + ' deg, lying flat on both posts; stands '
        + (G.BACK_OVER_POST/25.4).toFixed(2) + ' in proud of the tip' }));

  const seatLen = depth/Math.cos(slope);
  parts.push(panel('Chair seat', [[0,0],[clear,0],[clear,seatLen],[0,seatLen]],
    frame([-clear/2, 0, seatTop - T], [1,0,0], [0, Math.cos(slope), -Math.sin(slope)]),
    { kind:'shelf', note:'falls ' + (slope*180/Math.PI).toFixed(0) + ' deg to the rear; stops '
        + (stand/25.4).toFixed(2) + ' in short of the back, so no pocketing pass' }));

  return { parts, facts:{
    seatFront: seatTop,
    seatRear:  seatTop - depth*ts,
    backTop:   backTop,
    postTip:   postZ,
    backOverPost: backTop - postZ,
    cradle:[cy, cz], footprint: rearFootY, bay: clear,
    hip: 90 + (rake - slope)*180/Math.PI,
    tuck: G.TABLE - T - backTop
  }};
}

root.SYSTEM.chair = chair;



/* ── THE TABLES ───────────────────────────────────────────────────
   Storage in this system is orthogonal and the old box path builds
   it correctly. These two are not: the coffee table's legs are
   blades turned in plan, and the dining table's ends are held off
   every edge. Both need a panel that knows its own plane, which is
   the only reason the shaped path exists.

   COFFEE. Default is two side boards running the full depth, left
   uncut, because that is what he draws unless he says legs. Ask for
   legs and you get four blades, three quarters by six, each turned
   45 degrees in plan so it reads as a diamond from above and as a
   line from the side. A blade that thin is only stiff in one
   direction, so turning it 45 splits its stiffness between both -
   that is why the angle is structural here and not styling.

   DINING. The ends are held 3 in clear of every edge, which is the
   figure he gave for the 2-2. A spine ties them. The top overhangs
   on all four sides, so nobody's knee finds a leg where the edge
   said there was room. */

function coffee(S){
  S = S || {};
  const T = G.T, parts = [];
  const W = S.width || inch(48), D = S.depth || inch(22), H = S.height || G.COFFEE;
  const under = H - T;
  const rect = (w,h) => [[0,0],[w,0],[w,h],[0,h]];

  parts.push(panel('Coffee top', rect(W, D), frame([-W/2, -D/2, under], [1,0,0], [0,1,0]),
    { kind:'carcass' }));

  if(S.legs === 'blades' || S.legs === 4){
    const inset = S.inset || inch(4), bl = inch(6);
    const c = Math.cos(G.BLADE_PLAN), s = Math.sin(G.BLADE_PLAN);
    for(const sx of [-1, 1]) for(const sy of [-1, 1]){
      const cx = sx*(W/2 - inset), cy = sy*(D/2 - inset);
      parts.push(panel('Leg blade', rect(bl, under),
        frame([cx - c*bl/2, cy - s*bl/2, 0], [c, s, 0], [0,0,1]),
        { kind:'carcass', note:'three quarters by six, turned 45 deg in plan' }));
    }
  } else {
    const set = S.inset || inch(3);
    for(const sx of [-1, 1])
      parts.push(panel('Side board', rect(D, under),
        frame([sx*(W/2 - set) - (sx>0?0:T), -D/2, 0], [0,1,0], [0,0,1]),
        { kind:'carcass', note:'left uncut: the default unless legs are asked for' }));
  }
  return { parts, facts:{ top:H, under, bay:W - 2*T,
    legs:(S.legs==='blades'||S.legs===4)?'4 blades at 45':'2 side boards' } };
}

function table(S){
  S = S || {};
  const T = G.T, parts = [];
  const W = S.width || inch(72), D = S.depth || inch(36), H = S.height || G.TABLE;
  const clear = S.clear === undefined ? G.TRESTLE_CLEAR : S.clear;
  const under = H - T, endD = D - 2*clear;
  const rect = (w,h) => [[0,0],[w,0],[w,h],[0,h]];

  parts.push(panel('Table top', rect(W, D), frame([-W/2, -D/2, under], [1,0,0], [0,1,0]),
    { kind:'carcass' }));

  const ex = W/2 - clear - T;
  for(const sx of [-1, 1])
    parts.push(panel('Trestle end', rect(endD, under),
      frame([sx*ex - (sx>0?0:T), -endD/2, 0], [0,1,0], [0,0,1]),
      { kind:'carcass', note:(clear/25.4).toFixed(2) + ' in clear of every edge' }));

  const spine = 2*ex;
  parts.push(panel('Spine', rect(spine, inch(6)),
    frame([-spine/2, -T/2, under - inch(6)], [1,0,0], [0,0,1]),
    { kind:'shelf', note:'meets both ends flush' }));

  return { parts, facts:{ top:H, under, endDepth:endD, spine, bay:spine,
    clearEachEdge:clear, knee:under - G.SEAT_DINING } };
}

root.SYSTEM.coffee = coffee;
root.SYSTEM.table = table;

/* ── PARAMETRIC, ON THE REAL PANELS ───────────────────────────────
   Not a reconstruction. products.json holds the actual outlines and
   planes out of System.3dm, and this resizes THOSE. A panel is never
   replaced by an idealised one, so a rake stays a rake and a wedge
   stays the wedge he drew.

   Two rules, and they fall out of the material rather than taste:

   1. A panel whose face looks along the axis you are changing is an
      END or a DIVIDER. It does not stretch; it MOVES. Stretching it
      would change a thickness, and there is only one thickness in
      this system.

   2. Any other panel SPANS the axis, so its outline stretches along
      that axis's projection into the panel's own plane. Moving the
      corners in-plane is what keeps a raked back raked: pull its top
      and the board gets longer along its own lean, which is what a
      longer back actually is.

   The map keeps one thickness at each end and stretches what is
   between, so the clear opening tracks the size asked for and the
   end panels stay the thickness they are cut at. */

function remap(a, from, to, T){
  if(from <= 2*T || to <= 2*T) return a*(to/from);
  if(a <= T) return a;
  if(a >= from - T) return to - (from - a);
  return T + (a - T)*(to - 2*T)/(from - 2*T);
}

/* ── RESIZE BY CONTROL POINTS ─────────────────────────────────────
   Not a scale. Scaling multiplies every coordinate by the same
   factor, which is why the coffee table fell apart: its lower deck
   sits 7 mm inside the outer face of each leg blade, and a scale
   turns that 7 mm into 17 mm of overhang with the leg nowhere near
   the corner it is supposed to meet.

   What actually happens when a piece gets bigger is that the MEMBERS
   keep their size and the SPANS between them absorb the change. A
   leg is a leg at any width. A thickness is one thickness. A reveal
   someone drew at 7 mm is 7 mm.

   So the members are the control points. Each one that sits against
   an outside edge keeps its distance from that edge. Each one inside
   rides along. Their faces become the knots of a piecewise map, and
   every other panel's corners are carried through that map. A corner
   that sat 7 mm inside a blade still sits 7 mm inside it, because
   the blade's two faces are knots and the corner interpolates
   between them.

   This is also what keeps joinery honest: two parts that met before
   still meet, without anyone listing the joints. */

function pwl(knots){
  const k = knots.slice().sort((p, q) => p[0] - q[0]);
  const x = [], y = [];
  for(const [a, b] of k){
    if(x.length && Math.abs(a - x[x.length-1]) < 1e-6){ y[y.length-1] = Math.max(y[y.length-1], b); continue; }
    if(x.length && b < y[y.length-1]) continue;          // keep it monotonic
    x.push(a); y.push(b);
  }
  return a => {
    if(a <= x[0]) return y[0] + (a - x[0]);
    const n = x.length;
    if(a >= x[n-1]) return y[n-1] + (a - x[n-1]);
    let i = 0; while(i < n - 2 && a > x[i+1]) i++;
    const w = x[i+1] - x[i];
    return w < 1e-9 ? y[i] : y[i] + (a - x[i])*(y[i+1] - y[i])/w;
  };
}

function resize(product, want){
  const T = product.panels.length ? product.panels[0].t : G.T;
  const out = JSON.parse(JSON.stringify(product));

  for(let ax = 0; ax < 3; ax++){
    const from = out.size[ax], to = (want && want[ax]) || from;
    if(!to || Math.abs(to - from) < 1e-6) continue;

    const E = out.panels.map(p => {
      let a0 = 1e9, a1 = -1e9;
      for(const [uu, vv] of p.outline) for(const t of [0, p.t]){
        const a = p.o[ax] + p.u[ax]*uu + p.v[ax]*vv + p.n[ax]*t;
        if(a < a0) a0 = a; if(a > a1) a1 = a;
      }
      return [a0, a1];
    });
    const isMember = out.panels.map((p, i) => {
      const s = p.u[ax]*p.u[ax] + p.v[ax]*p.v[ax];
      return s < 1e-9 || ((p.fit && p.fit[ax]) || 'move') === 'move';
    });

    /* a member standing against an outside edge keeps its distance
       from that edge: that gap is a constant someone drew */
    const near = Math.max(2*T, 0.12*from);
    const knots = [[0, 0], [from, to]];
    const put = new Array(out.panels.length).fill(null);
    for(let i = 0; i < out.panels.length; i++){
      if(!isMember[i]) continue;
      const [a0, a1] = E[i], d0 = a0, d1 = from - a1;
      if(Math.min(d0, d1) > near) continue;
      const n0 = d0 <= d1 ? d0 : to - d1 - (a1 - a0);
      put[i] = n0 - a0;
      knots.push([a0, n0], [a1, n0 + (a1 - a0)]);
    }

    /* members further in ride on the map the edge ones make */
    let M = pwl(knots);
    for(let i = 0; i < out.panels.length; i++){
      if(!isMember[i] || put[i] !== null) continue;
      const mid = (E[i][0] + E[i][1])/2, sh = M(mid) - mid;
      put[i] = sh;
      knots.push([E[i][0], E[i][0] + sh], [E[i][1], E[i][1] + sh]);
    }
    M = pwl(knots);

    for(let i = 0; i < out.panels.length; i++){
      const p = out.panels[i];
      if(isMember[i]){ p.o[ax] += put[i]; continue; }
      const au = p.u[ax], av = p.v[ax], s = au*au + av*av;
      if(s < 1e-9){ p.o[ax] += M(E[i][0]) - E[i][0]; continue; }
      p.outline = p.outline.map(([uu, vv]) => {
        const a = p.o[ax] + au*uu + av*vv;
        const k = (M(a) - a)/s;
        return [+(uu + au*k).toFixed(4), +(vv + av*k).toFixed(4)];
      });
    }
    out.size[ax] = to;
  }
  return out;
}

/* what the piece actually measures once resized - never trusted from
   the figure asked for, always read back off the panels */
function measure(product){
  let lo = [ 1e9, 1e9, 1e9], hi = [-1e9,-1e9,-1e9], th = new Set();
  for(const p of product.panels){
    th.add(+p.t.toFixed(3));
    for(const [uu,vv] of p.outline) for(const t of [0, p.t]){
      for(let c = 0; c < 3; c++){
        const w = p.o[c] + p.u[c]*uu + p.v[c]*vv + p.n[c]*t;
        if(w < lo[c]) lo[c] = w;
        if(w > hi[c]) hi[c] = w;
      }
    }
  }
  return { size:[0,1,2].map(c => +(hi[c]-lo[c]).toFixed(2)), thicknesses:[...th], parts:product.panels.length };
}

/* A raked panel is measured at its faces, not its mid plane, so the
   thickness leans into the figure: moving a corner to the right mid
   plane height leaves the solid a millimetre or two out, and the
   error grows with the piece. Rather than model that, ask what came
   out and aim off by the difference. It is near linear, so twice is
   always enough. */
function fit(product, want, passes){
  const err = o => {
    const g = measure(o).size; let w = 0;
    for(let c = 0; c < 3; c++) if(want && want[c]) w = Math.max(w, Math.abs(want[c] - g[c]));
    return w;
  };
  let aim = (want || []).slice(), best = resize(product, aim), bestE = err(best);
  for(let n = 0; n < (passes === undefined ? 3 : passes) && bestE >= 0.25; n++){
    const got = measure(best).size;
    for(let c = 0; c < 3; c++) if(aim[c]) aim[c] += want[c] - got[c];
    const t = resize(product, aim), e = err(t);
    /* a figure can be out of reach: a piece cannot be narrower than
       a part of it that does not stretch. Aiming off then runs away,
       so keep the closest answer and stop. */
    if(e >= bestE - 1e-6) break;
    best = t; bestE = e;
  }
  return best;
}

root.SYSTEM.resize = resize;
root.SYSTEM.fit = fit;
root.SYSTEM.pwl = pwl;
root.SYSTEM.measure = measure;
root.SYSTEM.remap = remap;

})(typeof window !== 'undefined' ? window : globalThis);
