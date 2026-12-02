# Homepage shaders

The homepage and Studio share the DynLex scene descriptions in
`site/shaders/catalog.dl`, the pass-graph linker in `site/shaders/program.dl`,
and the shared UI renderer. Build their WGSL/GLSL and packaged graph together:

```bash
./scripts/build_web_root.sh
```

The builder compiles the descriptions and shaders, links their typed interfaces,
and publishes one complete output directory. Deployment serves each release's
assets from its immutable versioned URL.

## Canyon Rim

Canyon Rim uses a fixed Grand Canyon mesh generated from [USGS 3DEP elevation](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer)
and public-domain [USDA NAIP orthoimagery](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer)
from The National Map. The generator concentrates mesh samples along the
flyover and anchors procedural trees to the drawn surface on the wooded rim,
inner benches and side drainages. Nearby trees use more detailed crowns.
An indexed draw renders the terrain, trees, and finally a background triangle
at the far plane. Each vertex stores a position relative to the starting camera
and packed baked RGB. The fragment shader adds world-space rock detail and
filters it at the pixel scale. Shading needs no texture fetch or runtime mesh
generation. The 22-second camera path flies 1,760 metres into the canyon and
descends 730 metres past the wooded shoulders. The cloud layer drifts
independently, and a short dip marks the cut back to the rim in Studio.

Use `generate-canyon.py --sources` to print the pinned export URLs and SHA-256
digests. Save the matching rasters under the emitted filenames, then run
with NumPy and Pillow installed.

```bash
python3 tools/homepage-shaders/generate-canyon.py \
  --source .cache/canyon --output site/assets/shaders/geometry
./scripts/build_web_root.sh
```

## Volumetric geometry

`nano-choreography.dl` projects a deterministic density cloud generated from
[The Vitruvian Man by Fri](https://sketchfab.com/3d-models/the-vitruvian-man-6c0b99ce8463468fbd00f304dbe7e105),
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Download the pinned archive through Sketchfab, extract `Vitruvian.stl`, verify
the hashes recorded in `generate-point-cloud.py`, then run:

```bash
blender --background --python tools/homepage-shaders/generate-point-cloud.py -- \
  --stl .cache/homepage-shaders/source/The_Vitruvian_Man/Vitruvian.stl \
  --output site/assets/shaders/geometry/vitruvian-points.f32 \
  --metadata site/assets/shaders/geometry/vitruvian-points.json
./scripts/build_web_root.sh
```

The geometry file stores one `float32x4` record for each vertex of every point
micro-triangle. Each axis uses the `paired-unorm12` encoding to carry both the
procedural motorcycle source coordinate and the model-derived Vitruvian target
coordinate. This lets the same point population form both shapes without a
second buffer or a runtime geometry generator. Recursive spatial bisection
pairs neighboring regions of both shapes, so coherent flocks travel together
instead of dissolving into a random cloud. The fourth coordinate combines the
micro-triangle corner with a wheel bit, allowing the vertex shader to rotate the
generated tires, hubs, and spokes without moving nearby frame points. Its
metadata records the encoding, pairing, creator,
license, source URL, source hashes, modifications, generator seed, and density
counts. The packaged render graph names the compiled stages and geometry assets; rebuilding
updates them together.
