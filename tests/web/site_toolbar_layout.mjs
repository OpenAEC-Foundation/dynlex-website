import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2],{allocationLimit:32*1024*1024});
assert.equal(result.output,'Pause and Stop share a compact toolbar row on desktop and phones.\n');
assert.equal(result.allocations.live,0,'Toolbar rendering retained UI state');
console.log('Execution controls stay together on desktop and phones.');
