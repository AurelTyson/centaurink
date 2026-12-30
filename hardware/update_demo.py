"""Copies the parts into docs/model.json, for the 3D demo."""
import json
from pathlib import Path

import numpy as np

import pen_holder as ph

path = Path(__file__).parent.parent / "docs" / "model.json"
model = json.loads(path.read_text())

for name, part in {"clamp": ph.solid(ph.clamp()), "carriage": ph.carriage(), "screw": ph.screw()}.items():
    g = part.to_mesh()
    # Hundredths of a millimetre with one decimal, then weld what fell on the same point
    points = np.round(np.asarray(g.vert_properties)[:, :3].astype(float) * 100, 1)
    points, k = np.unique(points, axis=0, return_inverse=True)
    f = k.reshape(-1)[np.asarray(g.tri_verts)]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    model[name] = {"p": [int(v) if v == int(v) else v for v in points.ravel().tolist()], "i": f.ravel().tolist()}
    print(name, len(f), "triangles")

path.write_text(json.dumps(model, separators=(",", ":")))
