# DynLex website

The source for [dynlex.com](https://dynlex.com). Pages, editor behavior, games,
models, shaders and UI declarations are written in DynLex. The shared renderer
and controls come from [dynlex-ui](https://github.com/OpenAEC-Foundation/dynlex-ui).
The Studio page and reusable code editor come from [dynlex-ide](https://github.com/OpenAEC-Foundation/dynlex-ide).
The compiler and platform runtime come from [dynlex](https://github.com/OpenAEC-Foundation/dynlex).

## Build and preview

Install Python 3.10+ and Node.js 22+. No compiler checkout, C++ build or sibling
repository is needed. The build uses the pinned esbuild development dependency.

```bash
npm ci
python3 scripts/build_site.py
./scripts/view_web.sh 7000
```

For local iteration with an installed native compiler, select it explicitly:

```bash
DYNLEX_PROJECT_COMPILER=/absolute/path/to/dynlex python3 scripts/build_site.py
```

Both build paths use the package's standard library and produce Wasm. Shader
compilation uses the pinned browser compiler and shader translator.

Open http://127.0.0.1:7000/. The preview uses WebGPU when available, otherwise
WebGL2. Building does not open a window. The source map and static assets are
published into `build/site`.

The homepage presents readable code, recorded native/Python benchmark graphs,
and a rendered OpenGL/DynLex comparison above the vocabulary and Studio demos.
`/challenges/` contains River and Farm, including browser/account progress.
`/source/` exposes the actual build's homepage, styles, benchmark data, rendering
patterns and challenge declaration in editable DynLex source panes. Hover and
F12 inspect definitions; Save edited file downloads the active buffer. Changes
are local to that editor until saved into a checkout, rebuilt and deployed.
The build publishes the complete DynLex source snapshot as
`assets/website-project.json`, including initial semantic colors; the source
viewer uses it for imports as well as its editable entry files.

`/libraries/` provides searchable library cards, documentation links and pinned
SDK downloads. Its DynLex metadata and `/libraries/index.json` are generated from
the same dependency packages. Search and download behavior live in `site/libraries/`.
Deployment retains hash-addressed SDK ZIPs in a shared archive pool, including
archives migrated from older site releases, so release cleanup preserves download URLs.

Link to `/discord` from the site and Studio so previews use their own redirect.
Use [dynlex.com/discord](https://dynlex.com/discord) elsewhere. To rotate
the invite, update `DISCORD_INVITE` in `scripts/nginx_delivery.py` and deploy the
website. Production and local preview both redirect `/discord` and `/discord/`.

## Dependencies

`site/project.json` pins content-addressed compiler, UI and IDE archives in
`site/dependencies/`. Each archive is validated against its file hashes before
extraction. The build tools, standard library, runtime, installer and logo come
from the compiler package. Farm and River vocabulary belongs to this repository
under `site/language/` and is explicitly supplied to the embedded editor.

To update a dependency, export a package from its owning repository and run:

```bash
python3 scripts/update_dependency.py /absolute/path/to/exported-package.zip
python3 scripts/build_site.py
```

The compiler exports with `scripts/package_web_compiler.py --output PATH`.
dynlex-ui and dynlex-ide export with their `scripts/export_sdk.py` commands.
Local builds use the committed pins. The deployment workflow sets the compiler
pin to the tested SDK in its build checkout.

## Verification

```bash
./scripts/test_web_ui.sh
./scripts/test_web_browser.sh
```

Browser tests run muted in private Xvfb sessions. `DYNLEX_TEST_GRAPHICS` selects
`webgpu`, `webgl-no-adapter` or `webgl-no-api`; `DYNLEX_SITE_SCENARIO` selects
`homepage`, `source`, `discord`, `general`, `project`, `debugger`, `studio-layout`,
`libraries`, `farm`, `river-inspection`, `river`, `context-recovery`,
`editor-context` or `source-commit`. Native cross-checks can use an installed
compiler executable supplied through `DYNLEX_COMPILER`; normal builds and tests
use the pinned browser compiler.
Delivery verification additionally requires nginx (`DYNLEX_NGINX` may point to an
uninstalled executable) and OpenSSL for its HTTPS fixtures. Tests start nginx on
private local ports, without changing the system service.
[Startup measurements](docs/startup.md) document the cold mobile emulation and the
loading sequence.

## Deployment

Pushes to `master` in either `dynlex-website` or `dynlex` call this repository's
`.github/workflows/deploy.yml`. Compiler pushes supply the tested SDK from their
CI run. On website pushes the workflow calls the compiler's browser CI for the
current compiler commit. Both paths use the same release build, website tests,
and deployment. Pull requests run verification only. A manual dispatch can
deploy the selected website revision with the current compiler.

The workflow updates the package pin in its temporary checkout and publishes
the exact files that passed the website tests. Each release includes
`release.json` with the website commit, compiler commit, SDK content hash, and
browser Wasm SHA-256. Its SHA-256 determines the immutable release URL.
Both callers pass the existing `DEPLOY_SSH_KEY` secret and use `DEPLOY_HOST`,
`DEPLOY_PORT`, and `DEPLOY_USER` from Actions variables. GitHub repository
access is read-only. The Linux deployment host uses Git to read the public
master refs, `flock` to serialize both callers, and HTTPS to verify the live
compiler against the SDK manifest before cleanup.

See `site/README.md`, `docs/farm.md` and `docs/game-accounts.md` for application
details. `docs/extraction.json` records the original compiler revision and moved
file inventory. Compiler regression fixes remain in the compiler repository.
