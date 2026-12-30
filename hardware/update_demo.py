"""Copies the parts into docs/model.json, for the 3D demo and its STL downloads."""
import json
from pathlib import Path

import numpy as np

import pen_holder as ph

path = Path(__file__).parent.parent / "docs" / "model.json"
model = json.loads(path.read_text())
c = ph.clamp()
gauge = c.intersect(ph.box(-60, 60, -60, 5, ph.TOP - 16, ph.TOP + 1)).clean()

for name, part in {"clamp": ph.solid(c), "carriage": ph.carriage(), "screw": ph.screw(), "gauge": ph.solid(gauge)}.items():
    g = part.to_mesh()
    # Hundredths of a millimetre with one decimal, then weld what fell on the same point
    points = np.round(np.asarray(g.vert_properties)[:, :3].astype(float) * 100, 1)
    points, k = np.unique(points, axis=0, return_inverse=True)
    f = k.reshape(-1)[np.asarray(g.tri_verts)]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    model[name] = {"p": [int(v) if v == int(v) else v for v in points.ravel().tolist()], "i": f.ravel().tolist()}
    print(name, len(f), "triangles")

path.write_text(json.dumps(model, separators=(",", ":")))
