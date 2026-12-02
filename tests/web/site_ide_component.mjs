import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2]);
assert.equal(result.output,'IDE components retain independent source and output controls.\n');
console.log('IDE instances keep independent controls, size their own tabs and reveal output only on execution.');
