import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2],{cancelRequest:()=>true,allocationLimit:32*1024*1024});
assert.equal(result.output,'Run continues from entry, becomes Pause, resumes and hides Stop when idle.\n');
assert.equal(result.requests.find(item=>item.service==='compiler').payload.debugged,true);
assert.deepEqual(result.requests.filter(item=>item.service==='debugger').map(item=>item.payload.command),['continue','pause','continue']);
assert.equal(result.allocations.live,0,'Execution controls retained their session');
console.log('IDE execution controls follow idle, running and paused states.');
