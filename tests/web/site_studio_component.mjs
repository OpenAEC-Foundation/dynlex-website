import assert from 'node:assert/strict';
import {recordWebsiteProgram} from './recording_runtime.mjs';
const result=await recordWebsiteProgram(process.argv[2]);
assert.equal(result.output,'The standalone page embeds its reusable IDE.\n');
