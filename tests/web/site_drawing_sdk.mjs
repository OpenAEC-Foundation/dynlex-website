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
  const fixture=await fs.readFile(new URL('./site_drawing_program.dl',import.meta.url),'utf8');
  assert(fixture.startsWith('import ../../site/snippets/'));
  sources['squares.dl']=fixture.replace('import ../../site/','import ');
  assert(Object.hasOwn(sources,'snippets/square_drawing.dl'));
  assert(!Object.hasOwn(sources,'site/snippets/square_drawing.dl'));
  const request=path.join(temporary,'request.json'),artifact=path.join(temporary,'drawing.wasm');
  await fs.writeFile(request,JSON.stringify({sources,jobs:[{entry:'squares.dl',kind:'wasm',output:'drawing.wasm'}]}));
  execFileSync(process.execPath,[compilerPath('scripts/compile_project.mjs'),request,temporary],{stdio:'inherit',timeout:120000});
  execFileSync(process.execPath,[fileURLToPath(new URL('./site_drawing_program.mjs',import.meta.url)),artifact],{stdio:'inherit',timeout:10000});
  console.log('The published SDK compiles and runs the live drawing without website-internal package paths.');
} finally {await fs.rm(temporary,{recursive:true,force:true});}
