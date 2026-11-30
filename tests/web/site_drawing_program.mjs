import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';

const {output,requests,allocations}=await recordWebsiteProgram(process.argv[2],{allocationLimit:4*1024*1024});
const drawing=JSON.parse(output);
assert.equal(drawing.width,1000);
assert.equal(drawing.height,128);
assert.equal(drawing.vertices.length,60*6,'The authored loop did not draw ten squares');
assert.deepEqual(drawing.vertices.slice(0,2),[0,16]);
assert.deepEqual(drawing.vertices.slice(-6,-4),[900,96]);
assert.equal(requests.length,0,'Drawing primitives unexpectedly required a host UI');
assert.equal(allocations.live,0,'The compiled drawing retained temporary memory');
console.log('The editable drawing compiles to a standalone program and produces actual shared vector geometry.');
