import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';

const {output,requests,allocations,cancelled}=await recordWebsiteProgram(process.argv[2],{allocationLimit:16*1024*1024,cancelRequest:()=>{}});
assert.equal(output,'The drawing debounces edits, runs real geometry, retains successful output after errors and honors Stop.\n');
const builds=requests.filter(request=>request.service==='compiler');
assert.equal(builds.length,3);
assert.equal(builds[0].payload.entry,'squares.dl');
assert(builds[0].payload.sources['squares.dl'].startsWith('import snippets/square_drawing.dl\n\n'));
assert(builds[0].payload.sources['squares.dl'].includes('loop index from 0 to 10'));
assert.equal(builds[0].payload.target,'cpu');
assert.equal(requests.filter(request=>request.service==='program').length,1);
assert(cancelled.some(id=>requests[id-1].service==='compiler'),'Stop did not cancel the active drawing compilation');
assert.equal(allocations.live,0,'The drawing controller retained owned state');
console.log('Live drawing controller behavior and ownership passed.');
