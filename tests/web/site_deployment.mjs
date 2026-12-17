// Validate built assets and immutable release shells without compiling them twice.
import assert from 'node:assert/strict';
import {compilerPath} from '../../scripts/dependencies.mjs';
import {mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root=path.resolve(import.meta.dirname,'../..');
const directory=path.resolve(process.argv[2]??path.join(root,'build/site'));
const temporary=await mkdtemp(path.join(os.tmpdir(),'dynlex-site-deployment-'));
const release='0123456789abcdef0123456789abcdef01234567';
const base=`/releases/${release}/`;
try {
  const workflow=await readFile(path.join(root,'.github/workflows/deploy.yml'),'utf8');
  const publish=await readFile(path.join(root,'scripts/publish_release.sh'),'utf8');
  assert.match(workflow,/python3 scripts\/nginx_delivery\.py --root "\$DEPLOY_PATH"/);
  assert.match(publish,/mv -Tf "\$root\/current\.next" "\$root\/current"/);
  assert.match(publish,/nginx -t/);
  const pages=JSON.parse(await readFile(path.join(directory,'routes.json'),'utf8'));
  assert(pages.some(page=>page.path==='/river-character-sheet.html'),
    'The release omitted the production character inspection route');
  assert(pages.some(page=>page.path==='/libraries/index.html'),'The public library directory is absent');
  assert(pages.some(page=>page.path==='/challenges/index.html'),'Challenges have no independent release shell');
  assert(pages.some(page=>page.path==='/source/index.html'),'Website inspection has no release shell');
  const projectSnapshot=JSON.parse(await readFile(path.join(directory,'assets/website-project.json'),'utf8'));
  const snapshot=projectSnapshot.files;
  for(const name of ['site/pages/home.dl','site/home/appearance.dl','site/home/benchmarks.dl','site/snippets/drawing.dl','site/pages/challenges.dl','site/libraries/catalog.dl']) {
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
  const opening=scenes[0];
  assert.deepEqual(scenes.map(scene=>scene.id),['chromatophore','canyon-rim','paper-burn']);
  assert.equal(opening.duration,13);
  assert.deepEqual(opening.stages,['fragment']);
  const openingSource=await readFile(path.join(root,opening.source),'utf8');
  assert.equal(snapshot[opening.source],openingSource);
  assert.equal(await readFile(path.join(directory,'assets/shaders/chromatophore.dl'),'utf8'),openingSource);
  const [reveal]=opening.program.passes;
  assert.deepEqual(reveal.uniforms.map(input=>input.name).sort(),['height','time','width']);
  const textures=opening.program.assets.filter(asset=>asset.source);
  assert.deepEqual(textures.map(asset=>asset.name),['sepia','reef']);
  assert.deepEqual(reveal.resources.filter(r=>r.kind==='texture').map(r=>r.name),textures.map(asset=>asset.name));
  for(const asset of textures) {
    assert.equal(asset.format,'rgba8unorm-srgb');
    assert((await stat(path.join(directory,asset.source))).isFile(),asset.source);
  }
  const paper=scenes.at(-1);
  assert.equal(paper.id,'paper-burn');
  assert.deepEqual(paper.stages,['fragment']);
  const paperSource=await readFile(path.join(root,paper.source),'utf8');
  assert.equal(await readFile(path.join(directory,'assets/shaders/paper-burn.dl'),'utf8'),paperSource);
  assert.equal(snapshot[paper.source],paperSource);
  assert.equal(paper.program.passes.length,1);
  assert(paper.program.passes[0].uniforms.some(uniform=>uniform.name==='time'),'Paper Burn lost its clock');
  assert.deepEqual(paper.program.assets.filter(asset=>asset.source).map(asset=>[asset.name,asset.format]),[
    ['hearth_materials','rgba8unorm-srgb'],['hearth_room','rgba8unorm-srgb'],['hearth_room_depth','rgba8unorm-srgb']
  ]);
  for(const asset of paper.program.assets.filter(asset=>asset.source))
    assert((await stat(path.join(directory,asset.source))).isFile(),asset.source);
  const canyon=scenes.find(scene=>scene.id==='canyon-rim');
  const canyonSource=await readFile(path.join(root,canyon.source),'utf8');
  assert.equal(await readFile(path.join(directory,'assets/shaders/canyon-rim.dl'),'utf8'),canyonSource);
  assert.equal(snapshot[canyon.source],canyonSource);
  const surfaces=canyon.program.assets.filter(asset=>asset.source);
  assert.deepEqual(surfaces.map(asset=>asset.name),['canyon_rim','canyon_basin','canyon_rock','canyon_sky','canyon_scrub']);
  for(const asset of surfaces) {
    assert.equal(asset.format,'rgba8unorm-srgb');
    assert(asset.levels>1);
    assert((await stat(path.join(directory,asset.source))).isFile(),asset.source);
  }
  const [canyonPass]=canyon.program.passes;
  assert.deepEqual(canyonPass.resources.filter(r=>r.kind==='texture').map(r=>r.name),surfaces.map(asset=>asset.name));
  assert.equal(canyon.program.passes.length,1,'Canyon Rim must use one raster pass');
  assert.equal(canyonPass.vertexBuffers[0].source,canyon.geometry.path);
  assert.equal(canyonPass.indices,canyon.geometry.indices);
  const vertices=await readFile(path.join(directory,canyon.geometry.path));
  const indices=await readFile(path.join(directory,canyon.geometry.indices));
  const mesh=JSON.parse(await readFile(path.join(directory,canyon.geometry.metadata),'utf8'));
  const land=mesh.terrainVertices+mesh.treeVertices;
  assert.equal(vertices.length,(land+3)*16);
  assert.equal(indices.length,(mesh.terrainTriangles+mesh.treeTriangles+1)*12);
  for(let vertex=0;vertex<mesh.terrainVertices;vertex++) {
    const packed=vertices.readFloatLE(vertex*16+12);
    const lengthSquared=(packed>>14)**2+((packed>>7)&127)**2+(packed&127)**2;
    // Quantizing three unit-vector components can move the vector by at most half a step per axis.
    assert(Math.abs(Math.sqrt(lengthSquared)-127)<=Math.sqrt(3)/2,'Canyon Rim lost its normalized projection weights');
  }
  const treeFronts=[0,440,850,1350,1900,2620,3900];
  const woodedSegments=Array(treeFronts.length-1).fill(0);
  for(let vertex=mesh.terrainVertices;vertex<land;vertex++){
    assert.equal(vertices.readFloatLE(vertex*16+12)>>21,7,'Canyon Rim tree material changed');
    const distance=vertices.readFloatLE(vertex*16+8);
    const segment=treeFronts.findIndex((front,index)=>distance>=front&&distance<treeFronts[index+1]);
    if(segment>=0) woodedSegments[segment]++;
  }
  assert(woodedSegments.every(count=>count>400),
    `Canyon Rim needs tree geometry throughout the flight: ${woodedSegments.join(', ')}`);
  for(let offset=0;offset<indices.length-12;offset+=4)
    assert(indices.readUInt32LE(offset)<land,'A landscape triangle references the sky or an invalid vertex');
  for(let index=0;index<3;index++) {
    assert.equal(indices.readUInt32LE(indices.length-12+index*4),land+index);
    assert.equal(vertices.readFloatLE((land+index)*16+12),-1);
  }
  for(const [name,bytes] of [[canyon.geometry.path,vertices],[canyon.geometry.indices,indices]])
    for(const extension of ['br','gz'])
      assert((await stat(path.join(directory,name+'.'+extension))).size<bytes.length,'Missing compressed Canyon Rim geometry');
  const vertexStage=JSON.parse(await readFile(path.join(directory,'assets/shaders/canyon-rim.vertex.json'),'utf8'));
  const fragmentStage=JSON.parse(await readFile(path.join(directory,'assets/shaders/canyon-rim.fragment.json'),'utf8'));
  assert(vertexStage.uniforms.some(uniform=>uniform.name==='time'),'Canyon Rim lost its camera motion');
  assert(fragmentStage.uniforms.some(uniform=>uniform.name==='time'),'Canyon Rim lost its cloud animation');

  for(const file of [application.module,...application.fonts.flatMap(font=>[font.path,font.source]),'compiler/dynlex_web.js',
    'compiler/dynlex_web.wasm','compiler/dynlex_wgsl_translator.wasm',
    'platform/start.js','packages/dynlex-ui/platform/browser/application.js',
    'assets/games/river/wolf-mouth-guide.svg']) {
    assert((await stat(path.join(directory,file))).isFile(),file);
  }
  assert.equal(await readFile(path.join(directory,'install.sh'),'utf8'),
    await readFile(compilerPath('scripts/install_release.sh'),'utf8'));
  for (const name of ['dynlex_web.wasm','jemalloc-LICENSE.txt']) {
    assert((await readFile(path.join(directory,'compiler',name))).equals(
      await readFile(compilerPath('src/web/ide/public/compiler/'+name))),name);
  }
  console.log(`${pages.length} release shells resolve immutable assets; compiler, UI, fonts and installer are present.`);
} finally {
  await rm(temporary,{recursive:true,force:true});
}
