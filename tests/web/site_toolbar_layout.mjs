import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2],{allocationLimit:32*1024*1024});
assert.equal(result.output,'Program, paused debugging and Shader controls share the Search row on desktop and 320px phones.\n');
assert.equal(result.allocations.live,0,'Toolbar rendering retained UI state');
console.log('Execution controls stay together on desktop and phones.');
