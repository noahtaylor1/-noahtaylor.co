"""
Flower Grid — reservoir base
Noah Taylor

A square cup the 72 mm lattice cube drops into. It holds the water, the grid
holds the stems, and four spring fingers climbing the outside of the cube click
into the second row of lattice windows so the two travel as one piece.

The cup itself is a plain closed tub: no slot, no seam, nothing cut through the
wall below the waterline. All of the flex lives in the fingers, which stand
clear above the rim where they are never wet.

    python3 reservoir.py            writes reservoir.stl and testfit.stl

Everything is driven by GRID and CUP below. The three numbers worth measuring
on a real print before committing are marked MEASURE.
"""

import math
import struct

# ── the thing it has to fit ──────────────────────────────────────────────────
GRID = dict(
    size=72.0,       # MEASURE cube edge, across the outside of the lattice
    cells=7,         # windows per edge
    strut=1.7,       # MEASURE rail thickness on the outer face
    corner=0.0,      # MEASURE outer corner radius of the cube, 0 if sharp
)

# ── the cup ──────────────────────────────────────────────────────────────────
CUP = dict(
    clear=0.6,       # gap per side between grid and cup wall
    wall=2.4,        # cup wall
    floor=2.6,       # cup floor, print 6+ bottom layers
    height=16.0,     # outer height of the tub
    r_out=3.0,       # outer corner radius
    r_in=0.8,        # inner corner radius, stays under the corner clearance
    flare=0.8,       # rim lead-in, wall leans out over the top 2.5 mm
    flare_h=2.5,
    seg=8,           # arc segments per corner
)

FINGER = dict(
    on=True,         # False gives a plain drop-in tray, no snap
    count=4,         # one centred on each face
    width=10.0,
    thick=1.3,       # the spring; thinner is softer and safer, 1.1-1.6
    embed=1.6,       # how far the root sinks into the rim for a solid union
    row=2,           # which window row up the cube the barb lands in
    grab=0.7,        # how deep the barb sits inside the window
    land=1.2,        # flat height of the barb
    lead=2.2,        # ramp above the barb, the part that guides the grid in
    back=1.0,        # ramp below the barb; ratio to reach sets the pull-off
)


# ── small geometry helpers ───────────────────────────────────────────────────

def rsquare(side, r, seg):
    """Rounded square, counter-clockwise seen from +Z."""
    h = side / 2.0 - r
    if r <= 1e-6:
        return [(h, h), (-h, h), (-h, -h), (h, -h)]
    pts = []
    for cx, cy, a0 in ((h, h, 0), (-h, h, 90), (-h, -h, 180), (h, -h, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90.0 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def area(loop):
    s = 0.0
    for i in range(len(loop)):
        x0, y0 = loop[i]
        x1, y1 = loop[(i + 1) % len(loop)]
        s += x0 * y1 - x1 * y0
    return abs(s) / 2.0


def scaled(loop, side_from, side_to):
    """Same loop, offset to a different nominal side length."""
    k = side_to / side_from
    return [(x * k, y * k) for x, y in loop]


def wall_strip(tris, lo, hi, zlo, zhi, outward=True):
    """Quad strip between two equal-length loops at two heights."""
    n = len(lo)
    for i in range(n):
        a0 = (lo[i][0], lo[i][1], zlo)
        b0 = (lo[(i + 1) % n][0], lo[(i + 1) % n][1], zlo)
        a1 = (hi[i][0], hi[i][1], zhi)
        b1 = (hi[(i + 1) % n][0], hi[(i + 1) % n][1], zhi)
        if outward:
            tris += [(a0, b0, b1), (a0, b1, a1)]
        else:
            tris += [(a0, b1, b0), (a0, a1, b1)]


def cap(tris, loop, z, up=True):
    """Fan-fill a convex loop."""
    cx = sum(p[0] for p in loop) / len(loop)
    cy = sum(p[1] for p in loop) / len(loop)
    c = (cx, cy, z)
    n = len(loop)
    for i in range(n):
        a = (loop[i][0], loop[i][1], z)
        b = (loop[(i + 1) % n][0], loop[(i + 1) % n][1], z)
        tris.append((c, a, b) if up else (c, b, a))


def ring(tris, inner, outer, z):
    """Flat annulus between two equal-length loops, facing +Z."""
    n = len(inner)
    for i in range(n):
        p0 = (inner[i][0], inner[i][1], z)
        p1 = (outer[i][0], outer[i][1], z)
        p2 = (outer[(i + 1) % n][0], outer[(i + 1) % n][1], z)
        p3 = (inner[(i + 1) % n][0], inner[(i + 1) % n][1], z)
        tris += [(p0, p1, p2), (p0, p2, p3)]


def sweep(tris, levels):
    """Closed solid from a stack of (z, loop) with matching vertex counts."""
    for (z0, l0), (z1, l1) in zip(levels, levels[1:]):
        wall_strip(tris, l0, l1, z0, z1, outward=True)
    cap(tris, levels[0][1], levels[0][0], up=False)
    cap(tris, levels[-1][1], levels[-1][0], up=True)


def rotz(tris, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    return [tuple((x * ca - y * sa, x * sa + y * ca, z) for x, y, z in t) for t in tris]


# ── the lattice, as heights ──────────────────────────────────────────────────

def window_centre(row):
    """Height of the middle of window row `row` (0-based), measured from the
    bottom face of the cube. Rails sit at k*pitch, windows between them."""
    p = GRID["size"] / GRID["cells"]
    s = GRID["strut"]
    return row * p + (s + p) / 2.0


# ── parts ────────────────────────────────────────────────────────────────────

def tub():
    """The watertight cup. One closed shell, nothing cut through it."""
    c, w = CUP["clear"], CUP["wall"]
    s_in = GRID["size"] + 2 * c
    s_out = s_in + 2 * w
    h, t = CUP["height"], CUP["floor"]
    seg = CUP["seg"]

    out = rsquare(s_out, CUP["r_out"], seg)
    inn = rsquare(s_in, CUP["r_in"], seg)
    top = scaled(inn, s_in, s_in + 2 * CUP["flare"])   # rim lead-in
    z_flare = h - CUP["flare_h"]

    tris = []
    cap(tris, out, 0.0, up=False)                       # underside
    wall_strip(tris, out, out, 0.0, h, outward=True)    # outside
    cap(tris, inn, t, up=True)                          # inside floor
    wall_strip(tris, inn, inn, t, z_flare, outward=False)
    wall_strip(tris, inn, top, z_flare, h, outward=False)
    ring(tris, top, out, h)                             # rim
    return tris, s_in, s_out


def finger(s_in):
    """One spring finger, built on the +X face then rotated into place.

    Local frame: x is distance from the cup axis, y runs along the wall.
    The outer face is flat; the inner face carries the barb.
    """
    f = FINGER
    w, th = f["width"], f["thick"]
    v_out = s_in / 2.0 + th            # outer face, flush-ish with the wall
    v_in = s_in / 2.0                  # inner face, flush with the cup bore
    reach = CUP["clear"] + f["grab"]   # how far the barb must poke inward

    z_barb = CUP["floor"] + window_centre(f["row"])
    z_root = CUP["height"] - f["embed"]

    knots = [
        (z_root, 0.0),
        (z_barb - f["land"] / 2 - f["back"], 0.0),
        (z_barb - f["land"] / 2, reach),
        (z_barb + f["land"] / 2, reach),
        (z_barb + f["land"] / 2 + f["lead"], 0.0),
    ]

    levels = []
    for z, bump in knots:
        vi = v_in - bump
        levels.append((z, [(vi, -w / 2), (v_out, -w / 2), (v_out, w / 2), (vi, w / 2)]))

    tris = []
    sweep(tris, levels)
    return tris, z_barb, knots[-1][0]


def coupon(s_in):
    """A 34 mm offcut of rim with one finger on it. Print this first, press it
    onto a corner of the real grid, and feel whether it clicks."""
    L, w = 34.0, CUP["wall"]
    v_in, v_out = s_in / 2.0, s_in / 2.0 + w
    foot = 11.0
    tris = []
    # wall section, full cup height
    sweep(tris, [(z, [(v_in, -L / 2), (v_out, -L / 2), (v_out, L / 2), (v_in, L / 2)])
                 for z in (0.0, CUP["height"])])
    # foot so it stands up on the bed
    sweep(tris, [(z, [(v_in - foot, -L / 2), (v_in + 0.2, -L / 2),
                      (v_in + 0.2, L / 2), (v_in - foot, L / 2)])
                 for z in (0.0, CUP["floor"])])
    if FINGER["on"]:
        tris += finger(s_in)[0]
    # drop it to the origin in X so it sits near the bed centre
    return [tuple((x - v_in, y, z) for x, y, z in t) for t in tris]


# ── output ───────────────────────────────────────────────────────────────────

def write_stl(path, tris, name="flower-grid"):
    with open(path, "wb") as fh:
        fh.write(name.encode()[:80].ljust(80, b"\0"))
        fh.write(struct.pack("<I", len(tris)))
        for a, b, c in tris:
            u = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
            v = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
            n = (u[1] * v[2] - u[2] * v[1],
                 u[2] * v[0] - u[0] * v[2],
                 u[0] * v[1] - u[1] * v[0])
            m = math.sqrt(sum(k * k for k in n)) or 1.0
            fh.write(struct.pack("<3f", *(k / m for k in n)))
            for p in (a, b, c):
                fh.write(struct.pack("<3f", *p))
            fh.write(b"\0\0")


def main():
    tris, s_in, s_out = tub()
    z_barb = top = None
    if FINGER["on"]:
        base, z_barb, top = finger(s_in)
        for i in range(FINGER["count"]):
            tris += rotz(base, 90.0 * i)
    write_stl("reservoir.stl", tris)
    write_stl("testfit.stl", coupon(s_in), "flower-grid-testfit")

    p = GRID["size"] / GRID["cells"]
    bore = area(rsquare(s_in, CUP["r_in"], CUP["seg"]))
    depth = CUP["height"] - CUP["floor"]
    full = bore * depth / 1000.0
    print(f"cup          {s_out:.1f} mm square x {CUP['height']:.1f} tall, "
          f"bore {s_in:.1f}, floor {CUP['floor']:.1f}")
    print(f"lattice      pitch {p:.2f}, window rows at "
          f"{', '.join(f'{window_centre(r):.1f}' for r in range(3))} mm up the cube")
    if FINGER["on"]:
        free = z_barb - (CUP["height"] - FINGER["embed"])
        reach = CUP["clear"] + FINGER["grab"]
        strain = 1.5 * FINGER["thick"] * reach / (free ** 2) * 100
        print(f"finger       {FINGER['count']} x {FINGER['width']:.0f} wide, "
              f"{FINGER['thick']:.1f} thick, {free:.1f} free length")
        print(f"             barb {reach:.1f} inward at z {z_barb:.1f}, "
              f"tip of finger at {top:.1f}")
        print(f"             peak bending strain {strain:.2f}% "
              f"({'ok for PLA' if strain < 2 else 'too high, lengthen or thin it'})")
    print(f"water        {full:.0f} ml to the rim, "
          f"roughly {full * 0.62:.0f} ml once the grid displaces its share")
    print(f"triangles    {len(tris)}")


if __name__ == "__main__":
    main()
