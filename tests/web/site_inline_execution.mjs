import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2],{cancelRequest:()=>{}});
assert.equal(result.output,'All runnable examples own execution controls and defer their IDE output until execution.\n');
const builds=result.requests.filter(item=>item.service==='compiler');
assert.equal(builds.length,5);
assert(builds.every(item=>item.payload.debugged===true));
console.log('All embedded examples bind the shared IDE runner, toolbar and deferred output.');
