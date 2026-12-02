// Qualify the drawing against exactly the SDK snapshot delivered to browser workers.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {compilerPath} from '../../scripts/dependencies.mjs';

const site=path.resolve(process.argv[2]??'build/site');
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'dynlex-drawing-sdk-'));
try {
  const sources=JSON.parse(await fs.readFile(path.join(site,'sdk-sources.json'),'utf8'));
  const cases=[['site_drawing_program','squares.dl'],['site_drawing_shapes','shapes.dl']];
  for(const [name,entry] of cases) {
    const fixture=await fs.readFile(new URL('./'+name+'.dl',import.meta.url),'utf8');
    assert(fixture.startsWith('import ../../site/snippets/'));
    sources[entry]=fixture.replace('import ../../site/','import ');
  }
  assert(Object.hasOwn(sources,'snippets/drawing.dl'));
  assert(!Object.hasOwn(sources,'site/snippets/drawing.dl'));
  const request=path.join(temporary,'request.json');
  await fs.writeFile(request,JSON.stringify({sources,jobs:cases.flatMap(([name,entry])=>[
    {entry,kind:'wasm',output:name+'.wasm'},
    {entry,kind:'wasm',debugged:true,output:name+'.debugged.wasm'}
  ])}));
  execFileSync(process.execPath,[compilerPath('scripts/compile_project.mjs'),request,temporary],{stdio:'inherit',timeout:120000});
  for(const [name] of cases) execFileSync(process.execPath,[fileURLToPath(new URL('./'+name+'.mjs',import.meta.url)),path.join(temporary,name+'.wasm')],{stdio:'inherit',timeout:10000});
  for(const [name] of cases) assert(WebAssembly.validate(await fs.readFile(path.join(temporary,name+'.debugged.wasm'))),'The live drawing must compile with Pause and debug instrumentation');
  console.log('The published SDK runs ordinary drawing output and compiles its Pause/debug mode without website-internal paths.');
} finally {await fs.rm(temporary,{recursive:true,force:true});}
