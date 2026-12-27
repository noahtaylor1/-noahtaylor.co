import json, re, glob, os, math
ASM = '/mnt/user-data/outputs/artifacts/08e4aa06-2315-4170-a658-2596bf1633ef/project'
SRC = '/tmp/claude-0/s/245869983548/scratchpad/out/system-back.json'
MM  = 25.4
TH  = 0.75

# which product owns which panel, from the designer's own assemblies
own = {}
for f in sorted(glob.glob(os.path.join(ASM, '*.asm.txt'))):
    prod = os.path.basename(f)[:-8]
    if prod == 'main': continue
    for m in re.finditer(r'use p(\d+) = part\(', open(f).read()):
        own[int(m.group(1))] = prod

# his tables are drawn WITH their chairs round them. That is an
# arrangement, not a product: the catalog wants one of each thing, so
# every chair panel leaves the table it was drawn beside and joins the
# chair. The count of how many he set at each table is kept, because
# that is a real fact about the piece.
SEATS = [198,162,170,158,166,179,174,187,188]
BACKS = [200,161,169,157,165,180,173,186,189]
SIDES = [212,213,159,167,160,168,156,164,155,163,181,182,172,185,171,184,190,191]
CHAIR = set(SEATS+BACKS+SIDES)
SEAT_OF = {}
seated = {}
for i in CHAIR:
    if i in own and own[i] != 'dining_desk_chair':
        seated[own[i]] = seated.get(own[i], 0) + 1
        own[i] = '__chair_extra'

d = json.load(open(SRC))
P = {q['id']: q for pc in d['pieces'] for q in pc['parts']}
missing = [i for i in P if i not in own]
print('panels: %d   placed in a product: %d   unplaced: %s' % (len(P), len(P)-len(missing), missing or 'none'))

def W(q, uu, vv, t=0.0):
    return [q['origin'][c] + q['u'][c]*uu + q['v'][c]*vv + q['normal'][c]*t for c in range(3)]
def solid(q):
    return [W(q,uu,vv,t) for uu,vv in q['outline'] for t in (0.0, TH)]

prods = {}
for pid, q in sorted(P.items()):
    if own[pid] == '__chair_extra': continue
    prods.setdefault(own[pid], []).append((pid, q))

out = {'units':'mm', 'thickness':round(TH*MM,4), 'source':'System.3dm, as drawn and corrected',
       'products':[]}
for name, items in sorted(prods.items()):
    pts = [p for _,q in items for p in solid(q)]
    lo = [min(p[c] for p in pts) for c in range(3)]
    # Decide ONCE, here, how every panel answers to every dimension,
    # and write it into the product. A runtime guess cannot tell a
    # shelf sitting in a bay from a chair arm: both lie flat in the
    # plane and both are short. What separates them is whether a
    # divider stands at each end, which is a fact about the piece and
    # is cheap to read here. Baking it also means a wrong call is one
    # field to correct rather than a heuristic to re-tune.
    ext = {pid: [(min(w[c] for w in solid(q)), max(w[c] for w in solid(q)))
                 for c in range(3)] for pid, q in items}
    psize = [max(w[c] for w in pts) - lo[c] for c in range(3)]

    def divider_at(pid, ax, a):
        # What bounds a shelf is a MEMBER: anything thin along this
        # axis. Testing the face normal instead missed the coffee and
        # table-4 leg blades, which stand at 45 degrees in plan, so
        # the shelf between them was filed as unable to stretch and
        # the table could not be made smaller than its own shelf.
        for oid, r in items:
            if oid == pid: continue
            r0, r1 = ext[oid][ax]
            if (r1 - r0) > 0.25*psize[ax]: continue
            # It must bound this panel, not BE it. The coffee table
            # has two blades at each corner, so each was reading the
            # other as the divider at both its ends and filing itself
            # as able to stretch. A real bound does not straddle the
            # middle of what it bounds.
            mid = (ext[pid][ax][0] + ext[pid][ax][1])/2
            if r0 - 2/MM <= mid <= r1 + 2/MM: continue
            if r0 - 2/MM <= a <= r1 + 2/MM: return True
        return False

    span = {}
    for pid, q in items:
        rules = []
        for ax in range(3):
            a0, a1 = ext[pid][ax]
            inpl = q['u'][ax]**2 + q['v'][ax]**2
            frac = (a1 - a0)/psize[ax] if psize[ax] else 0
            if inpl < 1e-9:   rules.append('move')
            elif frac >= 0.6: rules.append('stretch')
            # A panel reaching across two fifths of the piece is
            # structure, not a member: a trestle leg that long, or a
            # door that tall, grows with the piece. Leaving them out
            # meant table 4 could not be made smaller than its own
            # legs and the console not shorter than its own door.
            elif frac >= 0.4 and inpl > 0.25: rules.append('stretch')
            else: rules.append('stretch' if (divider_at(pid, ax, a0) and
                                             divider_at(pid, ax, a1)) else 'move')
        span[pid] = rules

    # A cut list that says "Panel 212" is no use on a bench. The
    # generic read below is right for casework and wrong for the
    # rest: a chair side is not a divider and a table spine is not a
    # front. These nine pieces are known, so they are named for what
    # they are, per piece, rather than by a rule that cannot tell.
    def generic(pid, q):
        n = q['normal']; e = ext[pid]
        if abs(n[2]) > 0.9:
            if e[2][1] >= max(ext[o][2][1] for o,_ in items) - 1/MM: return 'Top'
            if e[2][0] <= min(ext[o][2][0] for o,_ in items) + 1/MM: return 'Bottom'
            return 'Shelf'
        if abs(n[0]) > 0.9:
            lo_ = min(ext[o][0][0] for o,_ in items); hi_ = max(ext[o][0][1] for o,_ in items)
            return 'Side' if (e[0][0] <= lo_ + 1/MM or e[0][1] >= hi_ - 1/MM) else 'Divider'
        if abs(n[1]) > 0.9:
            return 'Back' if e[1][1] >= max(ext[o][1][1] for o,_ in items) - 1/MM else 'Door'
        return 'Panel'

    def named(pid, q):
        n = q['normal']; e = ext[pid]
        wide = e[0][1] - e[0][0]
        if name in ('dining_desk_chair',):
            if abs(n[0]) > 0.9: return 'Side'
            if abs(n[1]) > 0.5: return 'Back'
            return 'Seat'
        if name == 'side_arm_chair':
            if abs(n[0]) > 0.9: return 'Side'
            if abs(n[1]) > 0.5: return 'Back'
            return 'Arm' if wide < 0.4*psize[0] else 'Seat'
        if name in ('kitchen_table_2_2', 'kitchen_table_4'):
            if abs(n[2]) > 0.9:
                return 'Top' if e[2][1] >= max(ext[o][2][1] for o,_ in items) - 1/MM else 'Lower shelf'
            if abs(n[0]) > 0.3 and abs(n[1]) > 0.3: return 'Leg blade'
            if abs(n[0]) > 0.9: return 'Trestle end'
            return 'Spine'
        if name == 'coffee_table':
            if abs(n[0]) > 0.3 and abs(n[1]) > 0.3: return 'Leg blade'
            if abs(n[2]) > 0.9:
                return 'Top' if e[2][1] >= max(ext[o][2][1] for o,_ in items) - 1/MM else 'Lower deck'
            return 'Side board'
        if name == 'side_bedside_table':
            if abs(n[2]) > 0.9:
                return 'Top' if e[2][1] >= max(ext[o][2][1] for o,_ in items) - 1/MM else 'Shelf'
            if abs(n[0]) > 0.9: return 'Side'
            return 'Door'          # his are drawn ajar, so they are not axis-aligned
        return generic(pid, q)

    panels = []
    for pid, q in items:
        panels.append({
            'name': named(pid, q),
            'fit': span[pid],
            'id': pid,
            'outline': [[round(a*MM,4), round(b*MM,4)] for a,b in q['outline']],
            'o': [round((q['origin'][c]-lo[c])*MM, 4) for c in range(3)],
            'u': [round(v,6) for v in q['u']],
            'v': [round(v,6) for v in q['v']],
            'n': [round(v,6) for v in q['normal']],
            't': round(TH*MM, 4)
        })
    out['products'].append({
        'id': name,
        'label': name.replace('_',' ').replace('side ','').strip().title(),
        'panels': panels,
        'size': [round((max(p[c] for p in pts)-lo[c])*MM, 1) for c in range(3)],
        'parts': len(panels),
        'fixed': name in ('dining_desk_chair', 'side_arm_chair'),
        'drawnWith': (seated.get(name, 0)//4) or None
    })

dst = '/home/user/-noahtaylor.co/malleable-system/products.json'
json.dump(out, open(dst,'w'), separators=(',',':'))
print()
for p in out['products']:
    print('  %-22s %2d panels   %6.0f x %5.0f x %5.0f mm' % (p['id'], p['parts'], *p['size']))
print()
print('wrote %s  (%.0f KB)' % (dst, os.path.getsize(dst)/1024))
