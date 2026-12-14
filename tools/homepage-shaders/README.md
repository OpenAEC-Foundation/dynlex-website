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
from The National Map. The generator reconstructs stepped ledges between
elevation samples, ray-sweeps each survey for shadows, and adds individual
tree shadows. The rim map covers 1,536 metres at one metre per texel and
the basin covers 26,624 metres at thirteen metres per texel. The maps
blend across their overlap. Tree roots intersect the actual mesh triangles.

One indexed draw renders the terrain, trees, and finally a sky triangle
at the far plane. Vertices store positions in metres and a packed float.
The top three bits select land (0) or trees (7). Three seven-bit fields
store square roots of the three terrain projection weights or tree RGB.
The shader combines these weights with world-space material samples,
selecting mip levels from the projected pixel footprint. Shadows and
trees stay anchored as the camera travels 1,330 metres north along the
survey grid and drops 519 metres over 22 seconds. The homepage plays the
first 11 seconds. The sky drifts independently.

The rock and ground materials and the cloud layer are generated WebP
assets. They are separate from the survey bake. The ImageGen prompts were

- **canyon-rock.webp** — Generate a perfectly square edge-to-edge seamless game material texture. A photogrammetry scan of 24 meters of actual Grand Canyon layered sandstone cliff directly face-on, no perspective. Tan, dusty rusty salmon, honey ochre pale cream and weathered grey natural stone, broken into extraordinarily finely detailed sedimentary horizontal ledges of very different widths and lengths, small deep recesses, random vertical faults, sun catching the broken crumbling lips of the ledges from upper left, subtle dark mineral streaks. Incredibly crisp, naturally high local contrast, coarse and small detail everywhere. No sky, no ground, no trees, no gradients, no vignette or text. Edges should tile.
- **canyon-scrub.webp** — A perfectly vertical straight-down ortho texture of a 75 by 75 metre patch of a wild rugged natural Grand Canyon South Rim hillside seen from a drone. Edge-to-edge square photogrammetry game terrain texture. Dry pale golden ochre sandy pea-gravel dirt, densely speckled with chipped chalky little fossil limestone rocks, a few larger warm tawny eroded stratified limestone stones scattered naturally, uneven bare patches and clustered patches of tiny olive, sage, and dark juniper-green low desert shrubs and dark leaf litter. Tiny individual shrubs about 1/100th width of the image. Real natural color. Lots of fine photographic detail at all scales. Short shadows fall to right. Even illumination throughout, no gradient. No roads, paths, manmade objects, structures, horizon or sky, no vignette or lettering. Full bleed, repeatable square seamless texture.
- **canyon-sky.webp** — Wide 3:2 panoramic real photograph of JUST dramatic broken cloud cover in the sky over the Grand Canyon, afternoon monsoon clearing. Aim camera slightly above the horizon. Bottom 12 percent luminous pale misty light powder blue at distant horizon, cloud banks in perspective. A broad band of bright silver white sunlit sculptural billowing cumulus throughout the middle overlaps layers of soft slate blue-grey storm cloud undersides with textured wispy edges and open patches of rich blue sky. A little warm sunlight streams from behind clouds near upper left. Natural exposure, restrained colors, infinite fine photographic detail, atmospheric depth. Sky only, filling 100% of frame right to bottom. No landscape, no birds, no trees, no ground, no lettering or graphics.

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
