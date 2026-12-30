"""Pen holder for the Elegoo Centauri Carbon 2 toolhead, fully 3D printed.

No screw, nut or insert to buy: a large printed thumbscrew holds the pen.

Frame of reference (mm): origin at the nozzle tip, +X right, +Y towards the
back of the printer, +Z up. The printer front is therefore at negative Y.
"""
import math
import struct
from pathlib import Path

import cadquery as cq
import numpy as np
from manifold3d import CrossSection, Manifold, Mesh      # pip install cadquery manifold3d

# --- Measured on the OpenCentauri CAD model: check them on the real printer ---
COVER_LEFT = -27.0      # cover side, left of the nozzle
COVER_RIGHT = 34.0      # cover side, right of the nozzle
COVER_FRONT = -37.4     # cover front face
COVER_TOP = 106.6       # cover top face

# --- Design parameters ---
FIT = 0.25              # clearance around the cover
GRIP = 0.5              # how far the pads squeeze the fixed shell
WALL = 3.2
ARM_BOTTOM = 82.0       # above the cutter lever (66.8)
ARM_BACK = -1.0         # in front of the X axis blocks (3.6)
SPINE_W = 26.0
SPINE_BOTTOM = 16.0
RAIL_ROOT, RAIL_TIP, RAIL_H = 8.0, 12.0, 3.0
SLIDE = 0.3             # clearance of the dovetail
CAR_H = 46.0
STOP_Z = 24.0           # carriage height when it hangs on the stops
PEN_D = 9.0

# --- Printed thumbscrew ---
PITCH = 3.0
R_MAJOR, R_MINOR = 6.0, 5.0     # 45 degree flanks: prints without support
THREAD_GAP = 0.3                # radial clearance; raise it if the screw binds
SCREW_L = 13.0                  # from the knob to the tip
KNOB_R, KNOB_H = 12.0, 6.0
SCREW_Z = 47.0                  # middle of the carriage: pushes the pen evenly into the V

TOP = COVER_TOP + 0.2 + WALL
SPINE_FRONT = COVER_FRONT - FIT - WALL
RAIL_FRONT = SPINE_FRONT - RAIL_H


def slab(pts, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).polyline(pts).close().extrude(z1 - z0)


def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))


def cover_outline(off):
    """Cover outline seen from above, offset outwards."""
    l, r, f = COVER_LEFT - off, COVER_RIGHT + off, COVER_FRONT - off
    return [(l, 40), (l, f + 2.4), (l + 8.2, f), (r - 8.4, f), (r, f + 2.4), (r, 40)]


def clamp():
    inner = slab(cover_outline(FIT), ARM_BOTTOM - 1, COVER_TOP + 0.2)
    outer = slab(cover_outline(FIT + WALL), ARM_BOTTOM, TOP)
    body = outer.cut(inner).intersect(box(-60, 60, -60, ARM_BACK, 0, 200))
    # Free the two arms from the top plate so that they can flex
    plate_back = -30.0
    for x0, x1 in ((COVER_LEFT - FIT, -15.0), (15.0, COVER_RIGHT + FIT)):
        body = body.cut(box(x0, x1, plate_back, 1, COVER_TOP - 5, TOP + 1))
    body = body.cut(box(-15.1, 15.1, -13.0, 1, COVER_TOP - 5, TOP + 1))
    # Pads that squeeze the fixed shell, behind the magnetic cover
    for x, s in ((COVER_LEFT, 1), (COVER_RIGHT, -1)):
        r = 3.0
        pad = (cq.Workplane("XY").workplane(offset=ARM_BOTTOM).center(x + s * (GRIP - r), -5.0)
               .circle(r).extrude(TOP - ARM_BOTTOM))
        keep = box(x - FIT - 0.5, x + 5, -10, 0, 0, 200) if s > 0 else box(x - 5, x + FIT + 0.5, -10, 0, 0, 200)
        body = body.union(pad.intersect(keep))
    # Spine and dovetail rail
    h = SPINE_W / 2
    body = body.union(box(-h, h, SPINE_FRONT, SPINE_FRONT + WALL, SPINE_BOTTOM, TOP))
    a, b = RAIL_ROOT / 2, RAIL_TIP / 2
    body = body.union(slab([(-a, SPINE_FRONT + .01), (a, SPINE_FRONT + .01), (b, RAIL_FRONT), (-b, RAIL_FRONT)],
                           SPINE_BOTTOM, TOP))  # up to the top: no overhang when printed upside down
    # Two 45 degree stops at the bottom of the rail
    for x0, x1 in ((-h, -8.0), (8.0, h)):
        stop = (cq.Workplane("YZ").workplane(offset=x0)
                .polyline([(SPINE_FRONT + .01, SPINE_BOTTOM), (SPINE_FRONT - 4, SPINE_BOTTOM),
                           (SPINE_FRONT - 4, STOP_Z - 4), (SPINE_FRONT + .01, STOP_Z)]).close().extrude(x1 - x0))
        body = body.union(stop)
    return body.clean()


V_APEX = -44.64         # virtual apex of the 90 degree V that centres the pen
CAR_BACK = SPINE_FRONT - 0.35
CAR_FRONT = -65.5
POCKET_FRONT = -57.5


def pen_axis(d=PEN_D):
    return V_APEX - d / 2 * 2 ** .5


def pen_front(d=PEN_D):
    return pen_axis(d) - d / 2


def solid(part, tol=0.02):
    """CadQuery part to Manifold, for the threads: light and always watertight."""
    v, f = part.val().tessellate(tol, 0.12)
    v, k = np.unique(np.round([p.toTuple() for p in v], 4), axis=0, return_inverse=True)    # weld the faces
    f = k.reshape(-1)[np.array(f)]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    return Manifold(Mesh(v.astype(np.float32), f.astype(np.uint32)))


def thread(gap, length, turn=0.0):
    """Threaded rod along +Z. A single thread is a slightly off-round section that turns as it rises."""
    n, pts = 48, []
    for i in range(n):
        u = PITCH * i / n                       # root .5, flank 1, crest .5, flank 1
        k = 0 if u < .5 else u - .5 if u < 1.5 else 1 if u < 2 else 3 - u
        r, t = R_MINOR + gap + k * (R_MAJOR - R_MINOR), 2 * math.pi * i / n + math.radians(turn)
        pts.append((r * math.cos(t), r * math.sin(t)))
    turns = length / PITCH
    return Manifold.extrude(CrossSection([pts]), length, round(turns * 32), 360 * turns)


def to_y(part, y):
    """Lay a part built along +Z on the screw axis, starting at y and pointing to the pen."""
    if isinstance(part, Manifold):
        return part.rotate((-90, 0, 0)).translate((0, y, SCREW_Z))
    return part.rotate((0, 0, 0), (1, 0, 0), -90).translate((0, y, SCREW_Z))


def phase(y):
    """Angle of the thread at y when the screw touches a pen of PEN_D."""
    return 360 * (y - (pen_front() - SCREW_L)) / PITCH


def screw():
    """Thumbscrew, built as printed: knob on the bed, tip up."""
    knob = cq.Workplane("XY").circle(KNOB_R).extrude(KNOB_H).faces("<Z or >Z").chamfer(.8)
    for i in range(8):
        a = math.pi / 4 * (i + .5)
        knob = knob.cut(cq.Workplane("XY").center((KNOB_R + 1.4) * math.cos(a), (KNOB_R + 1.4) * math.sin(a)).circle(3.2).extrude(KNOB_H))
    neck = cq.Workplane("XY").workplane(offset=KNOB_H - .5).circle(R_MINOR).extrude(1.5)
    # Domed tip: it pushes the pen at one point and does not drag it round
    h, r = 1.6, R_MAJOR
    dome = (cq.Workplane("XZ").moveTo(0, -1).lineTo(r + .5, -1).lineTo(r + .5, SCREW_L - h).lineTo(r, SCREW_L - h)
            .threePointArc((r * .55, SCREW_L - h * .3), (0, SCREW_L)).close().revolve(360, (0, 0, 0), (0, 1, 0)))
    rod = (thread(0, SCREW_L) ^ solid(dome)).simplify(0.01)
    return solid(knob.union(neck)) + rod.translate((0, 0, KNOB_H))


def mounted_screw(d=PEN_D):
    """Thumbscrew in the machine frame, tight on a pen of diameter d."""
    y = pen_front(d) - SCREW_L
    return to_y(screw().translate((0, 0, -KNOB_H)).rotate((0, 0, phase(y))), y)


def carriage():
    h = SPINE_W / 2
    z0, z1 = STOP_Z, STOP_Z + CAR_H
    body = box(-h, h, CAR_FRONT, CAR_BACK, z0, z1)
    body = body.edges("|Z and <Y").fillet(6)
    # Dovetail channel
    s = SLIDE
    a, b = RAIL_ROOT / 2 + s * 1.3, RAIL_TIP / 2 + s * 1.3
    y0, y1 = CAR_BACK + .01, RAIL_FRONT - s
    body = body.cut(slab([(-a, y0), (a, y0), (b, y1), (-b, y1)], z0 - 1, z1 + 1))
    # Pen pocket: truncated V at the back, straight walls in front
    yt, w, yf = -46.1, 6.2, -57.5
    ht = V_APEX - yt
    yv = V_APEX - w
    body = body.cut(slab([(-ht, yt), (ht, yt), (w, yv), (w, yf), (-w, yf), (-w, yv)], z0 - 1, z1 + 1))
    # Threaded hole, straight through the front wall
    y1 = CAR_FRONT - 1
    hole = to_y(thread(THREAD_GAP, 13.0, phase(y1)), y1)
    # Flattened teardrop on top: the crown of the hole prints without sagging
    r, c = R_MINOR + THREAD_GAP, 6.5
    drop = (cq.Workplane("XZ").workplane(offset=-y1).center(0, SCREW_Z)
            .polyline([(-r * .7071, r * .7071), (r * .7071, r * .7071), (r * 1.4142 - c, c), (c - r * 1.4142, c)]).close().extrude(-13.0))
    mouth = to_y(cq.Workplane("XY").circle(R_MAJOR + THREAD_GAP + 1).workplane(offset=2).circle(R_MAJOR + THREAD_GAP - 1).loft(), CAR_FRONT)
    # Room for the end of the screw inside the pocket
    room = to_y(cq.Workplane("XY").circle(R_MAJOR + THREAD_GAP + .1).extrude(4.8), POCKET_FRONT)
    return (solid(body.clean()) - solid(drop) - solid(mouth) - solid(room) - hole).simplify(0.01)


def write_stl(path, m):
    g = m.to_mesh()
    t = np.asarray(g.vert_properties)[:, :3][np.asarray(g.tri_verts)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    d = np.zeros(len(t), np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]))
    d["n"], d["v"] = n, t
    with open(path, "wb") as f:
        f.write(bytes(80) + struct.pack("<I", len(t)) + d.tobytes())


def print_ready():
    """Every part the way it goes on the bed: no supports needed."""
    c = clamp()
    gauge = c.intersect(box(-60, 60, -60, 5, TOP - 16, TOP + 1)).clean()

    def lay(part, x=0, y=0, flip=False):
        if flip:
            part = part.rotate((180, 0, 0))
        b = part.bounding_box()
        return part.translate((x - b[0], y - b[1], -b[2]))

    parts = {"gauge": lay(solid(gauge), flip=True), "clamp": lay(solid(c), flip=True),
             "carriage": lay(carriage()), "screw": lay(screw())}
    parts["plate"] = parts["clamp"] + lay(parts["carriage"], 78) + lay(parts["screw"], 79, 32)
    return parts


if __name__ == "__main__":
    out = Path(__file__).parent / "stl"
    out.mkdir(exist_ok=True)
    for name, part in print_ready().items():
        b = part.bounding_box()
        print(f"{name:9} {b[3]:.1f} x {b[4]:.1f} x {b[5]:.1f} mm, {part.volume() / 1000 * 1.27:.1f} g of PETG if solid, {part.status().name}")
        write_stl(out / f"{name}.stl", part)
