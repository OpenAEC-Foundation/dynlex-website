import assert from 'node:assert/strict';
import {verifySourceCallColor} from './editor_feature_checks.mjs';
import {sourceHeaderProbe} from './studio_controls.mjs';

export async function verifyInlineExecution({command,evaluate,waitFor,controls,capture}) {
  const run=async expected=>{
    const header=await evaluate(sourceHeaderProbe('main.dl'));
    assert(header,'An embedded IDE has no source header');
    assert.equal(header.icons.length,5,'An embedded IDE must put Run beside Search');
    const before=await evaluate('window.siteProbe.programOutput.length');
    await controls.click(header.icons[4].x,header.icons[4].y);
    await waitFor(`window.siteProbe.programOutput.slice(${before})===${JSON.stringify(expected+'\n')}`,{timeout:120000});
    await waitFor(`window.colorProbe.some(item=>item.text.trim()===${JSON.stringify(expected)})`);
  };
  await controls.revealText('Try this in Studio');
  assert(!await evaluate('window.colorProbe.some(item=>item.text.trim()==="Output")'),'An idle example exposed its output tab');
  await verifySourceCallColor({waitFor,text:'print line'});
  await run('64');
  await capture('inline-square-console');
  let header=await evaluate(sourceHeaderProbe('main.dl'));
  await controls.click(header.file.x,header.file.y+60);
  await controls.key('KeyA','a',65,2);
  await command('Input.insertText',{text:'import lib/std.dl\n\nprint line 81\n'});
  await waitFor('document.querySelector("textarea").value.includes("print line 81")');
  await run('81');
  for(const tab of ['Define','Call','Remix']) {
    await controls.clickText(tab);
    await controls.revealText('Try these phrases in Studio');
    await verifySourceCallColor({waitFor,text:tab==='Remix'?'announce line':'show line'});
    await run('The sketch is alive.');
    await capture('inline-vocabulary-'+tab.toLowerCase());
  }
  await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor('window.colorProbeViewport?.width===390');
  await controls.revealText('Try these phrases in Studio');
  assert(!await evaluate('window.colorProbe.some(item=>["Files","Problems","Output"].includes(item.text.trim()))'),'Small IDEs retained panel tabs');
  await run('The sketch is alive.');
  await capture('inline-mobile-console');
  header=await evaluate(sourceHeaderProbe('main.dl'));
  await controls.click(header.file.x,header.file.y+60);
  await controls.key('KeyA','a',65,2);
  await command('Input.insertText',{text:'import lib/std.dl\nset counter to 0\nloop while counter < 1000000000:\n    increment counter\n'});
  const active=`(${sourceHeaderProbe('main.dl')})`;
  header=await evaluate(active);
  const started=await evaluate('window.siteProbe.debugEvents.length');
  await controls.click(header.icons[4].x,header.icons[4].y);
  await waitFor(`${active}?.icons.length===6`,{timeout:120000});
  await waitFor(`window.siteProbe.debugEvents.length>${started} && window.siteProbe.debugEvents.at(-1)?.type==="program-resumed"`);
  header=await evaluate(active);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:header.icons[4].x,y:header.icons[4].y});
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Pause")');
  const pausing=await evaluate('window.siteProbe.debugEvents.length');
  await controls.click(header.icons[4].x,header.icons[4].y);
  await waitFor(`window.siteProbe.debugEvents.length>${pausing} && window.siteProbe.debugEvents.at(-1)?.type==="program-paused"`);
  await waitFor('window.colorProbe.some(item=>item.text.includes("counter ="))');
  await capture('inline-mobile-paused');
  header=await evaluate(active);
  const resuming=await evaluate('window.siteProbe.debugEvents.length');
  await controls.click(header.icons[4].x,header.icons[4].y);
  await waitFor(`window.siteProbe.debugEvents.length>${resuming} && window.siteProbe.debugEvents.at(-1)?.type==="program-resumed"`);
  await waitFor('!window.colorProbe.some(item=>item.text.includes("counter ="))');
  header=await evaluate(active);
  await controls.click(header.icons[5].x,header.icons[5].y);
  await waitFor(`${active}?.icons.length===5`);
  console.log('Every embedded IDE runs edited source and prints inside its own console; compact IDEs hide their panel tabs.');
}
