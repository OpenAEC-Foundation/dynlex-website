import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const {output,requests,allocations}=await recordWebsiteProgram(process.argv[2],{allocationLimit:32*1024*1024});
assert.equal(output,'Website inspection loads actual project files, saves edits and retains them after a failed reload.\n');
assert.deepEqual(requests.filter(entry=>['fetch','download'].includes(entry.service)),[
  {service:'fetch',payload:{url:'assets/website-sources.json'}},
  {service:'download',payload:{name:'site/pages/home.dl',type:'text/plain;charset=utf-8',content:'import lib/std.dl\nprint line 99'}}
]);
assert(requests.some(entry=>entry.service==='log' && entry.payload.level==='error' && entry.payload.message.includes('503')));
assert.equal(allocations.live,0,'Source inspection retained its snapshot or editor state');
console.log('Actual website source can be inspected, edited and downloaded.');
