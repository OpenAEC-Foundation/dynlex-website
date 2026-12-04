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

## Paper Burn

Paper Burn uses one live fragment pass in the homepage and Studio. The WebP
textures provide world-space hearth materials and baked daylight for the room.
The room also has a linear disparity texture. The shader intersects it in the
camera's reference frame so nearer furniture shifts relative to the walls.
The curved paper, ash, flames, reflected firelight, smoke, and embers are
computed live. The depth model runs only while preparing the room asset.

The room bake and material photographs use ImageGen. The room prompt set a
low camera inside a furnished late-medieval manor room with window daylight.
The material prompts specified face-on, neutrally lit limestone, flagstones,
rag paper and soot. The disparity bake uses
[Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small).
