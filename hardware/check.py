"""Checks the parts against each other: fits, clearances, thread, overhangs. Run after any change to a dimension."""
import math

import numpy as np
from manifold3d import Manifold

import pen_holder as ph

failed = False


def ok(name, good, detail=""):
    global failed
    failed |= not good
    print("ok  " if good else "FAIL", name, detail)


def overhang(part):
    """Area steeper than 50 degrees from vertical, off the bed, in print position (mm2)."""
    g = part.to_mesh()
    t = np.asarray(g.vert_properties)[:, :3][np.asarray(g.tri_verts)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    a = np.linalg.norm(n, axis=1)
    keep = a > 1e-9
    down = -n[keep, 2] / a[keep]
    z = t[keep].mean(axis=1)[:, 2]
    return float((a[keep] / 2)[(down > math.sin(math.radians(50))) & (z > .3)].sum())


clamp, carriage, screw = ph.solid(ph.clamp()), ph.carriage(), ph.screw()

for lift in (0, .4, 2, 10, 38):
    v = (clamp ^ carriage.translate((0, 0, lift))).volume()
    ok(f"carriage slides, lifted {lift} mm", v < 1e-3, f"overlap {v:.3f} mm3")

for d in (7, 8, 9, 10, 10.5):
    s = ph.mounted_screw(d)
    pen = Manifold.cylinder(100, d / 2 - .02, quality=128).translate((0, ph.pen_axis(d), 0))
    tip = ph.pen_front(d)
    grip = min(tip - 1.6, ph.POCKET_FRONT) - max(ph.CAR_FRONT + 1, tip - ph.SCREW_L)
    ok(f"pen {d} mm fits", (pen ^ carriage).volume() < 1e-3)
    ok(f"pen {d} mm: screw turns freely", (s ^ carriage).volume() < 1e-3 and (s ^ clamp).volume() < 1e-3)
    ok(f"pen {d} mm: thread engagement", grip > 5, f"{grip:.1f} mm")

s = ph.mounted_screw()
v = (s.translate((0, ph.PITCH / 2, 0)) ^ carriage).volume()
ok("thread holds when pulled", v > 10, f"{v:.0f} mm3 in the way")

for name, part in ph.print_ready().items():
    if name != "plate":
        a = overhang(part)
        ok(f"{name} prints without supports", a < 150, f"{a:.0f} mm2 of steep facets, on thread edges and small bridges")

raise SystemExit(failed)
