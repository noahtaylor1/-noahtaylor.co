# Flower Grid — reservoir base

A square cup the 72 mm lattice cube drops into. It holds the water, the grid
holds the stems, and it comes off to be washed.

```bash
python3 reservoir.py     # reservoir.stl + testfit.stl
python3 preview.py       # reservoir.svg, drawn from the same numbers
```

## The shape of it

78 mm square, 16 mm tall, 73.2 mm bore — 0.6 mm of air per side around the
cube, with the top 2.5 mm of the wall flared out 0.8 mm so the grid finds its
way in rather than catching on the rim. Floor 2.6 mm. About 72 ml to the brim,
call it 45 ml of actual water once the lattice has displaced its share, and the
fill line sits 4 mm below the rim so it does not slop.

The cube sits right down on the floor of the cup, which is what you want: the
bottom row and a half of cells are under water, so a stem pushed all the way
down through the lattice has its cut end in the water rather than hanging above
it.

## Why the snap is four fingers and not a lip

The thing that nearly sank this: **snap fits need length.** The bending strain
in a cantilever goes as 1/L², so a short stiff tab does not flex, it breaks.

A bead running around the inside of the cup wall — the obvious first idea —
would need the 73 mm wall to bow 1.3 mm inward over a free length of maybe 6 mm.
That is about 6% strain. PLA yields around 2.5%. It would crack on the first
assembly, and if it didn't, the force to push it on would be in the hundreds of
newtons. Cutting relief slots in the wall to soften it is the standard fix, and
it is exactly what you cannot do here, because every slot is a leak.

So the springs live **above the waterline instead of in it**: four fingers,
10 mm wide and 1.3 mm thick, standing up off the rim and climbing the outside
of the cube. Each one has a barb that pokes 1.3 mm inward and drops into the
third row of lattice windows. The cup itself stays a plain closed tub — no
slot, no seam, nothing cut through the wall below the rim.

| | |
|---|---|
| free length of each finger | 14.8 mm |
| deflection to clear the barb | 1.3 mm |
| peak bending strain | 1.16% — comfortable for PLA, easy for PETG |
| push-on force, all four | ≈31 N in PLA, ≈19 N in PETG (7 lbf / 4 lbf) |

The barb's underside is a 45° ramp, so it prints without support and it lets go
under a deliberate pull rather than needing a tool.

**The cost of this, stated plainly:** the fingers have to be that long to be
springs at all, so they reach about 29 mm up a 72 mm cube — call it 40% of the
height. Four slim white tabs on a white lattice. I think it reads as deliberate,
but it is a visible change to the object and you should look at the test print
before you decide. If you don't like it, set `FINGER["on"] = False` and you get
a clean drop-in tray with no snap at all; the grid's own weight and the 0.6 mm
clearance hold it steady enough for a shelf, just not for picking the piece up
by the cube.

## Before you print the real one

`testfit.stl` is a 34 mm offcut of the rim with one finger on it — about 20
minutes of printing. Press it onto a corner of an actual Flower Grid. You are
checking three things: that it clicks, that the barb lands in a window instead
of on a rail, and that the 0.6 mm clearance isn't sloppy.

Three numbers in `reservoir.py` are marked MEASURE because I took them off a
photograph, not off the CAD:

- `GRID["size"]` — the cube edge as printed, not as designed
- `GRID["strut"]` — rail thickness on the outer face, about 1.7 mm
- `GRID["corner"]` — outer corner radius of the cube, 0 if it is sharp

The pitch falls out of size ÷ 7 (10.29 mm). If the as-printed cube is over size,
the clearance absorbs it; if it is a lot over, raise `CUP["clear"]`.

## Printing it

Open side up, no supports needed anywhere. The fingers print vertically and the
barb overhang is 45°.

**Print it in PETG, not PLA.** It will be full of water for days at a time and
washed over and over, and PETG is better on all three counts: it doesn't
hydrolyse, it is tougher at the finger roots, and it survives warm water. PLA
works and the strain figures above are fine for it, but it softens around 55 °C,
so cold water only, never a dishwasher — which is the constraint you already
named.

For a tub that actually holds water: 4 perimeters, 6 bottom layers, 0.2 mm,
and nudge the flow up a percent or two. FDM walls seep at the layer lines if
they are thin, and this part has no second chance at it — test it over a sink
for an hour before it goes near a table.

The STL carries the tub and the four fingers as overlapping closed solids
(the fingers sink 1.6 mm into the rim). Slice it as one object and let the
slicer union them, which every current slicer does correctly.

## Honest caveats

- **45 ml is not much water.** Fresh flowers in a warm room will drink that in
  a couple of days. This is a top-it-up object, not a fill-and-forget one.
- **Wall mode and water are mutually exclusive.** The hanging-to-dry trick that
  the product is built around does not survive a full reservoir. The cup is for
  the upright display mode, and it should be sold as the thing that lets the
  Grid take fresh flowers rather than only dried ones.
- **Lifting the grid out drips.** The lattice carries water in every cell it
  passes through. Worth a line in the care copy.
