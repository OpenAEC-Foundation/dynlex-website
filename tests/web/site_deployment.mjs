// Validate built assets and immutable release shells without compiling them twice.
import assert from 'node:assert/strict';
import {compilerPath} from '../../scripts/dependencies.mjs';
import {mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {assertNanoGeometry} from './homepage_shader_point_cloud.mjs';

const root=path.resolve(import.meta.dirname,'../..');
const directory=path.resolve(process.argv[2]??path.join(root,'build/site'));
const temporary=await mkdtemp(path.join(os.tmpdir(),'dynlex-site-deployment-'));
const release='0123456789abcdef0123456789abcdef01234567';
const base=`/releases/${release}/`;
try {
  const workflow=await readFile(path.join(root,'.github/workflows/deploy.yml'),'utf8');
  assert.match(workflow,/RELEASE: \$\{\{ github\.sha \}\}/);
  assert.match(workflow,/python3 scripts\/build_site\.py --base "\/releases\/\$RELEASE\/" --output "\$RUNNER_TEMP\/site"/);
  assert.match(workflow,/mv -Tf "\$DEPLOY_PATH\/current\.next" "\$DEPLOY_PATH\/current"/);
  assert.match(workflow,/python3 scripts\/nginx_delivery\.py --root "\$DEPLOY_PATH"/);
  assert.match(workflow,/mv "\$DEPLOY_PATH\/\.nginx-\$RELEASE\.conf" "\$config_path"/);
  assert.match(workflow,/-mmin \+1440/);
  assert.match(workflow,/! -name current ! -name libraries/);
  const pages=JSON.parse(await readFile(path.join(directory,'routes.json'),'utf8'));
  assert(pages.some(page=>page.path==='/river-character-sheet.html'),
    'The release omitted the production character inspection route');
  assert(pages.some(page=>page.path==='/libraries/index.html'),'The public library directory is absent');
  assert(pages.some(page=>page.path==='/challenges/index.html'),'Challenges have no independent release shell');
  assert(pages.some(page=>page.path==='/source/index.html'),'Website inspection has no release shell');
  const projectSnapshot=JSON.parse(await readFile(path.join(directory,'assets/website-project.json'),'utf8'));
  const snapshot=projectSnapshot.files;
  for(const name of ['site/pages/home.dl','site/home/appearance.dl','site/home/benchmarks.dl','site/snippets/square_drawing.dl','site/pages/challenges.dl','site/libraries/catalog.dl']) {
    const source=name==='site/libraries/catalog.dl'?null:await readFile(path.join(root,name),'utf8');
    if(source!==null) {
      assert.equal(snapshot[name],source,`The inspectable source for ${name} differs from the build`);
      assert(projectSnapshot.highlights[name].tokens.data.length>0,`No initial colors for ${name}`);
    }
    else assert.equal(typeof snapshot[name],'string','The snapshot omitted generated library metadata');
  }
  const catalog=JSON.parse(await readFile(path.join(directory,'libraries/index.json'),'utf8'));
  for(const library of catalog.libraries) {
    const archive=`/libraries/${library.name}/${library.source.contentHash}.zip`;
    assert.equal(library.source.url,archive,'Catalog downloads must survive website release cleanup');
    assert((await stat(path.join(directory,archive.slice(1)))).isFile(),archive);
  }
  const generated=spawnSync('python3',['-c',`
import json,sys
from pathlib import Path
root,directory,output=map(Path,sys.argv[1:4])
base=sys.argv[4]
sys.path.insert(0,str(root/'scripts'))
from build_site import write_routes,asset_base
write_routes(root/'site',output,json.loads((directory/'routes.json').read_text()),asset_base(base),json.loads((root/'site/project.json').read_text())['fonts'])
`,root,directory,temporary,base],{encoding:'utf8'});
  assert.equal(generated.status,0,generated.stderr);
  for(const page of pages) {
    const filename=path.join(temporary,page.path.slice(1));
    const html=await readFile(filename,'utf8');
    let resources=0;
    for(const tag of html.matchAll(/<(?:img|link|script|source|video|audio)\b[^>]*>/gi)) {
      for(const attribute of tag[0].matchAll(/\s(?:src|href|poster)\s*=\s*["'](.*?)["']/gi)) {
        const url=attribute[1];
        if(/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url)) continue;
        assert(url.startsWith(base),`${filename} contains unversioned resource ${url}`);
        assert((await stat(path.join(directory,url.slice(base.length)))).isFile(),url);
        resources++;
      }
    }
    assert(resources>=2,`${filename} did not load its renderer and icon`);
  }
  const farm=JSON.parse(await readFile(path.join(directory,'assets/games/farm/program.json'),'utf8'));
  const farmClear=farm.passes.find(pass=>pass.color?.view?.image==='scene_multisample').color.clear;
  assert.equal(farmClear[3],1,'The Farm horizon must cover pixels beyond the distant plane');
  assert(farmClear[2]>farmClear[1]&&farmClear[1]>farmClear[0],'The Farm clear color must share its blue atmosphere');
  const application=JSON.parse(await readFile(path.join(directory,'application.json'),'utf8'));
  const scenes=JSON.parse(await readFile(path.join(directory,'assets/shaders/index.json'),'utf8'));
  assertNanoGeometry(scenes.find(scene=>scene.id==='nano-choreography'),directory,root);
  for(const file of [application.module,...application.fonts.flatMap(font=>[font.path,font.source]),'compiler/dynlex_web.js',
    'compiler/dynlex_web.wasm','compiler/dynlex_wgsl_translator.wasm',
    'platform/start.js','packages/dynlex-ui/platform/browser/application.js',
    'assets/games/river/wolf-mouth-guide.svg']) {
    assert((await stat(path.join(directory,file))).isFile(),file);
  }
  assert.equal(await readFile(path.join(directory,'install.sh'),'utf8'),
    await readFile(compilerPath('scripts/install_release.sh'),'utf8'));
  console.log(`${pages.length} release shells resolve immutable assets; compiler, UI, fonts and installer are present.`);
} finally {
  await rm(temporary,{recursive:true,force:true});
}
