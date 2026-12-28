# Complex Mechanical Engineering Examples

This guide presents three verified parametric parts and assembly workflows built with `@open-cad/core` and **CDML v1.1** using the canonical zero-re-eval lifecycle (`initialize -> cdml -> exports -> clear`).

All geometry is defined mathematically through datum charts, `<polyline>` / `<param-curve>` wires, `SE(3)` sweeps, predicate fillets, implicit fields, exact CSG Booleans, and `<assembly>` mates — zero hardcoded primitives.

## Example 1: Parametric Flanged Plate with Constrained Sketch & Rolling-Ball Fillet

This example builds a flanged plate with a central parametric bore, applies a predicate-filtered rolling-ball fillet to vertical outer corners, and exports STEP, STL, and a 3D cutaway PNG from a single evaluation (`evalCount === 1`).

```typescript
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({ wasm: { shared: 'auto' } });

const source = `
cdml(version="1.1", units="mm") {
  defs {
    var(id="plate_w",  value="80.0", min="40.0", max="140.0", unit="mm");
    var(id="plate_d",  value="50.0", min="30.0", max="100.0", unit="mm");
    var(id="plate_h",  value="12.0", min="4.0",  max="30.0",  unit="mm");
    var(id="bore_r",   value="10.0", min="3.0",  max="20.0",  unit="mm");
    var(id="fillet_r", value="4.0",  min="1.0",  max="10.0",  unit="mm");
    expr(id="hw", expr="plate_w * 0.5");
    expr(id="hd", expr="plate_d * 0.5");
    material(id="al6061", name="Aluminum 6061-T6") {
      prop(name="rho", value="2.70", unit="g/cm3");
    }
    assert(id="margin", expr="min(hw, hd) gt bore_r + 5.0", error="Bore leaves insufficient margin");
  }
  body {
    sketch(id="sk_plate", chart="XY") {
      wire(id="w_outer", closed="true", role="outer") {
        polyline(pts="-hw -hd; hw -hd; hw hd; -hw hd");
      }
      wire(id="w_bore", closed="true", role="hole") {
        param-curve(id="c_bore", param="t", domain="0 1",
          u-expr="ref(bore_r) * cos(2 * PI * t)",
          v-expr="ref(bore_r) * sin(2 * PI * t)");
      }
    }
    brep(id="solid_plate", material="al6061") {
      sweep(id="sw_plate", sketch="sk_plate", cap-ends="true") {
        trajectory { translate(x="0", y="0", z-expr="ref(plate_h) * v"); }
      }
      fillet(id="f_corners",
        edge-predicate="abs(tz) gt 0.99 and sqrt(x^2 + y^2) gt ref(bore_r) + 2.0",
        radius-expr="ref(fillet_r)");
    }
    probe(id="plate_vol", type="volume", target="solid_plate");
  }
  exports {
    tessellate(target="solid_plate", chord-tol="0.02", angle-tol="0.05");
  }
}
`;

try {
  const model = cad.cdml(source);
  const check = model.check();
  const stepText = model.toStep();
  const stlBytes = model.toStl({ binary: true });
  const cutawayPng = model.toSection({ mode: 'cutaway3d', format: 'png' });
  console.log({ openE: check.openE, stepBytes: stepText.length, stlBytes: stlBytes.byteLength, pngBytes: cutawayPng.byteLength });
  cad.clear();
} finally {
  cad.dispose();
}
```

## Example 2: Multi-Part Mated Assembly with BOM, Explode & Multi-Body STEP

Load `examples/assemblies/gear_shaft_assembly.cdml` (or `examples/assemblies/bolted_flange_clamp.cdml`) to solve `SE(3)` coaxial and planar mates, inspect BOM mass, animate explode views without re-evaluating geometry, and export a multi-body ISO 10303-21 AP214 STEP file:

```typescript
import fs from 'node:fs';
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({ wasm: { shared: 'auto' } });
const xml = fs.readFileSync('examples/assemblies/gear_shaft_assembly.cdml', 'utf8');

try {
  const model = cad.cdml(xml);
  const bom = model.bom();
  console.log('Assembly BOM:', bom);

  // Zero-re-eval explode animation & multi-body AP214 STEP export
  model.setExplode(0.5);
  const explodedMesh = model.toThreeData();
  const assemblyStep = model.toStep();
  const sectionPng = model.toSection({ mode: '2d', format: 'png' });
  console.log({ tris: explodedMesh.triangleCount, stepLen: assemblyStep.length, sectionBytes: sectionPng.byteLength });
  cad.clear();
} finally {
  cad.dispose();
}
```

## Example 3: Stress-Modulated TPMS Rib Bracket (`examples/aerospace/tpms_rib_bracket.cdml`)

Combine an exact `SE(3)` swept B-Rep flange (`0b00`), a `0x1F0000` external FEM scalar field (`<field-slot>`), and an implicit Gyroid TPMS core (`0b10`) via exact CSG (`0b01`):

```typescript
import fs from 'node:fs';
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({ wasm: { shared: 'auto' } });
const xml = fs.readFileSync('examples/aerospace/tpms_rib_bracket.cdml', 'utf8');

try {
  const model = cad.cdml(xml, {
    vars: { flange_w: 96.0, wall_margin: 3.5 },
  });
  const check = model.check();
  const telemetry = model.telemetry();
  console.log({ openE: check.openE, volumeMm3: telemetry.volume_mm3, meshVolMm3: telemetry.mesh_volume_mm3 });
  cad.clear();
} finally {
  cad.dispose();
}
```
