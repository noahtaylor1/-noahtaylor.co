"""
Flower Grid reservoir — drawings.

    python3 preview.py        writes reservoir.svg

Two views, both read straight off the same parameters as reservoir.py, so the
drawing cannot drift from the model: an isometric of the cup, and a section
through one spring finger with the lattice drawn in behind it.
"""

import math
import struct

import reservoir as R

BG, INK, FAINT = "#0a0a0a", "#f5f5f7", "#2c2c2e"
MUTED, WATER = "#a1a1a6", "#2f5d7c"


# ── isometric render ─────────────────────────────────────────────────────────

def read_stl(path):
    d = open(path, "rb").read()
    n = struct.unpack("<I", d[80:84])[0]
    out = []
    for i in range(n):
        o = 84 + i * 50
        v = struct.unpack("<12f", d[o:o + 48])
        out.append((v[3:6], v[6:9], v[9:12]))
    return out


def iso(tris, w, h, pad=18):
    c30, s30 = math.cos(math.radians(30)), math.sin(math.radians(30))
    proj = lambda p: ((p[0] - p[1]) * c30, (p[0] + p[1]) * s30 - p[2])
    depth = lambda t: sum(p[0] + p[1] + p[2] for p in t) / 3.0

    pts = [proj(p) for t in tris for p in t]
    x0 = min(p[0] for p in pts); x1 = max(p[0] for p in pts)
    y0 = min(p[1] for p in pts); y1 = max(p[1] for p in pts)
    k = min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0))
    ox = (w - (x1 - x0) * k) / 2 - x0 * k
    oy = (h - (y1 - y0) * k) / 2 - y0 * k
    to = lambda p: (proj(p)[0] * k + ox, proj(p)[1] * k + oy)

    light = (-0.45, -0.6, 0.66)
    body = []
    for t in sorted(tris, key=depth):
        a, b, c = t
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        m = math.sqrt(sum(q * q for q in n)) or 1.0
        n = [q / m for q in n]
        if (n[0] - n[1]) * 0.577 + n[2] * 0.577 <= 0.001:
            continue                                    # back face
        lam = max(0.0, sum(n[i] * light[i] for i in range(3)))
        g = int(34 + 200 * (0.18 + 0.82 * lam ** 0.9))
        g = max(0, min(255, g))
        pa, pb, pc = to(a), to(b), to(c)
        body.append(
            f'<path d="M{pa[0]:.2f} {pa[1]:.2f}L{pb[0]:.2f} {pb[1]:.2f}'
            f'L{pc[0]:.2f} {pc[1]:.2f}Z" fill="rgb({g},{g},{g+2 if g<253 else g})" '
            f'stroke="rgb({g},{g},{g})" stroke-width="0.4"/>')
    return body


# ── section through a finger ─────────────────────────────────────────────────

def section(w, h):
    g, cup, f = R.GRID, R.CUP, R.FINGER
    pitch = g["size"] / g["cells"]
    s_in = g["size"] + 2 * cup["clear"]
    s_out = s_in + 2 * cup["wall"]

    top_z = 42.0
    k = min((h - 74) / top_z, (w - 210) / s_out)
    ox, oy = w * 0.40, h - 42
    X = lambda x: ox + x * k          # x is distance from the cup axis
    Y = lambda z: oy - z * k

    o = []
    rect = lambda x0, x1, z0, z1, fill, extra="": o.append(
        f'<rect x="{X(x0):.2f}" y="{Y(z1):.2f}" width="{(x1-x0)*k:.2f}" '
        f'height="{(z1-z0)*k:.2f}" fill="{fill}" {extra}/>')

    # ── the lattice behind the section, drawn in elevation
    gz = cup["floor"]
    half = g["size"] / 2
    cut = top_z + 3
    o.append('<g opacity="0.9">')
    for row in range(g["cells"] + 1):                    # horizontal rails
        z0 = gz + row * pitch
        if z0 < cut:
            rect(-half, half, z0, min(z0 + g["strut"], cut), "#d8d8dc")
    for col in range(g["cells"] + 1):                    # vertical rails
        x0 = -half + col * pitch
        if col == g["cells"]:
            x0 = half - g["strut"]
        rect(x0, x0 + g["strut"], gz, cut, "#c4c4c9")
    o.append("</g>")
    o.append(f'<line x1="{X(-half):.2f}" y1="{Y(cut):.2f}" x2="{X(half):.2f}" '
             f'y2="{Y(cut):.2f}" stroke="{BG}" stroke-width="7"/>')
    o.append(label(X(0), Y(cut) - 9, "72 mm lattice cube", MUTED, size=9.5))

    # ── water
    fill_z = cup["height"] - 4.0
    rect(-s_in / 2, s_in / 2, cup["floor"], fill_z, WATER, 'opacity="0.5"')
    o.append(f'<line x1="{X(-s_in/2):.2f}" y1="{Y(fill_z):.2f}" '
             f'x2="{X(s_in/2):.2f}" y2="{Y(fill_z):.2f}" stroke="#6ba8cc" '
             f'stroke-width="1.1"/>')

    # ── cup, as a filled outline
    hgt, fl, wl = cup["height"], cup["floor"], cup["wall"]
    flare = cup["flare"]
    pts = [(-s_out / 2, 0), (s_out / 2, 0), (s_out / 2, hgt),
           (s_in / 2 + flare, hgt), (s_in / 2, hgt - cup["flare_h"]),
           (s_in / 2, fl), (-s_in / 2, fl), (-s_in / 2, hgt - cup["flare_h"]),
           (-s_in / 2 - flare, hgt), (-s_out / 2, hgt)]
    d = "M" + "L".join(f"{X(x):.2f} {Y(z):.2f}" for x, z in pts) + "Z"
    o.append(f'<path d="{d}" fill="{INK}" stroke="none"/>')

    # ── finger, right hand side only
    if f["on"]:
        v_out = s_in / 2 + f["thick"]
        v_in = s_in / 2
        reach = cup["clear"] + f["grab"]
        zb = cup["floor"] + R.window_centre(f["row"])
        knots = [(cup["height"] - f["embed"], 0.0),
                 (zb - f["land"] / 2 - f["back"], 0.0),
                 (zb - f["land"] / 2, reach),
                 (zb + f["land"] / 2, reach),
                 (zb + f["land"] / 2 + f["lead"], 0.0)]
        inner = [(v_in - b, z) for z, b in knots]
        d = ("M" + f"{X(v_out):.2f} {Y(knots[0][0]):.2f}"
             + "L" + f"{X(v_out):.2f} {Y(knots[-1][0]):.2f}"
             + "L" + "L".join(f"{X(x):.2f} {Y(z):.2f}" for x, z in reversed(inner)) + "Z")
        o.append(f'<path d="{d}" fill="{INK}" stroke="none"/>')
        o.append(f'<path d="{d}" fill="none" stroke="#7fd4a0" stroke-width="1.2"/>')

        # arrow: the barb pushes in here
        ax = X(v_in - reach)
        ax = X(v_out)
        o.append(f'<line x1="{ax+46:.1f}" y1="{Y(zb):.2f}" x2="{ax+6:.1f}" '
                 f'y2="{Y(zb):.2f}" stroke="#7fd4a0" stroke-width="1" '
                 f'marker-end="url(#ar)"/>')
        o.append(label(ax + 52, Y(zb) - 2, f'barb {reach:.1f} in,',
                       "#7fd4a0", anchor="start"))
        o.append(label(ax + 52, Y(zb) + 11, f'window row {f["row"]+1}',
                       "#7fd4a0", anchor="start"))
        root = cup["height"] - f["embed"]
        o.append(f'<line x1="{ax+30:.1f}" y1="{Y(root):.2f}" x2="{ax+30:.1f}" '
                 f'y2="{Y(zb):.2f}" stroke="{MUTED}" stroke-width="0.7"/>')
        o.append(label(ax + 36, Y((root + zb) / 2) + 3,
                       f'{zb-root:.0f} mm of spring', MUTED, anchor="start", size=9.5))

    # ── notes
    o.append(f'<line x1="{X(-s_out/2)-46:.1f}" y1="{Y(fill_z):.2f}" '
             f'x2="{X(-s_out/2)-2:.1f}" y2="{Y(fill_z):.2f}" stroke="#6ba8cc" '
             f'stroke-width="0.7"/>')
    o.append(label(X(-s_out / 2) - 50, Y(fill_z) + 3.5, "fill line", "#6ba8cc",
                   anchor="end", size=9.5))
    o.append(label(X(-s_out / 2) - 10, Y(hgt / 2) - 3, f'{s_out:.0f} sq', MUTED,
                   anchor="end", size=9.5))
    o.append(label(X(-s_out / 2) - 10, Y(hgt / 2) + 10, f'{hgt:.0f} tall', MUTED,
                   anchor="end", size=9.5))
    o.append(label(X(-s_out / 2) - 10, Y(0) + 4, "no slot, no seam", MUTED,
                   anchor="end", size=9.5))
    o.append(label(X(-s_out / 2) - 10, Y(0) + 17, "below the rim", MUTED,
                   anchor="end", size=9.5))
    return o


def label(x, y, text, fill, anchor="middle", size=10.5):
    return (f'<text x="{x:.1f}" y="{y:.1f}" fill="{fill}" font-size="{size}" '
            f'text-anchor="{anchor}" font-family="-apple-system,Helvetica,sans-serif">'
            f'{text}</text>')


def main():
    W, H = 980, 470
    left, right = 430, W - 430
    body = iso(read_stl("reservoir.stl"), left, H - 40)
    sec = section(right, H - 40)

    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">',
           f'<defs><marker id="ar" markerWidth="7" markerHeight="7" refX="6" refY="3.5" '
           f'orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#7fd4a0"/></marker></defs>',
           f'<rect width="{W}" height="{H}" fill="{BG}"/>',
           f'<g transform="translate(0,28)">{"".join(body)}</g>',
           label(left / 2, H - 16, "the cup, grid lifted out", MUTED, size=11),
           f'<line x1="{left}" y1="34" x2="{left}" y2="{H-34}" stroke="{FAINT}" stroke-width="1"/>',
           f'<g transform="translate({left},28)">{"".join(sec)}</g>',
           label(left + right / 2, H - 16, "section through one finger", MUTED, size=11),
           "</svg>"]
    open("reservoir.svg", "w").write("".join(out))
    print("reservoir.svg")


if __name__ == "__main__":
    main()
