import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {studioToolbar} from './studio_controls.mjs';

export async function verifyRunControls({command,evaluate,waitFor,controls,capture,origin}) {
  const source='import lib/std.dl\nset counter to 0\nloop while true:\n    increment counter\n';
  await command('Page.navigate',{url:origin+'/ide/index.html?code='+encodeURIComponent(source)});
  await waitFor('window.siteProbe?.paints>2 && window.colorProbe.some(item=>item.text.trim()==="Program")');
  const context={controls,evaluate};
  await studioToolbar(context,'Run');
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Pause")');
  const stopPoint=()=>evaluate(`(() => {
    const primary=window.colorProbe.find(item=>item.text.trim()==='Pause');
    return window.iconProbe.filter(item=>Math.abs(item.y-primary.y)<5 && item.x>primary.x+primary.width/2).sort((a,b)=>a.x-b.x)[0];
  })()`);
  const stop=await stopPoint();
  if(!stop) { await capture('studio-missing-stop'); console.log(JSON.stringify(await evaluate('({text:window.colorProbe.slice(0,24),icons:window.iconProbe})'))); }
  assert(stop,'A running program has no Stop control');
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:stop.x,y:stop.y});
  await waitFor('window.colorProbe.some(item=>item.text==="Stop (Shift+F5)")');
  await capture('studio-running-controls');
  const pauses=await evaluate('window.siteProbe.debugEvents.filter(event=>event.type==="program-paused").length');
  await studioToolbar(context,'Pause');
  await waitFor(`window.siteProbe.debugEvents.filter(event=>event.type==='program-paused').length>${pauses}`);
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Run") && window.siteProbe.visible.includes("Paused.")');
  await capture('studio-paused-controls');
  const builds=await evaluate('window.siteProbe.builds.length');
  const resumes=await evaluate('window.siteProbe.debugEvents.filter(event=>event.type==="program-resumed").length');
  await studioToolbar(context,'Run');
  await waitFor(`window.siteProbe.debugEvents.filter(event=>event.type==='program-resumed').length>${resumes}`);
  assert.equal(await evaluate('window.siteProbe.builds.length'),builds,'Resuming recompiled the program');
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Pause")');
  const runningStop=await stopPoint();
  await controls.click(runningStop.x,runningStop.y);
  await waitFor('window.siteProbe.visible.includes("Stopped.") && window.colorProbe.some(item=>item.text.trim()==="Debug")');
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:runningStop.x,y:runningStop.y});
  await pause(800);
  assert(!await evaluate('window.colorProbe.some(item=>item.text==="Stop (Shift+F5)")'),'An idle IDE still exposes Stop');
  await capture('studio-idle-controls');

  await command('Page.navigate',{url:origin+'/ide/index.html?mode=shader&scene=event-horizon'});
  await waitFor('window.siteProbe?.visible.some(text=>text.startsWith("Shader compiled in")) && window.colorProbe.some(item=>item.text.trim()==="Pause")');
  const shaderBuilds=await evaluate('window.siteProbe.builds.length');
  await studioToolbar(context,'Pause');
  await waitFor('window.siteProbe.visible.includes("Resume preview")');
  await capture('studio-shader-paused-controls');
  await studioToolbar(context,'Run');
  await waitFor('window.siteProbe.visible.includes("Pause preview") && window.colorProbe.some(item=>item.text.trim()==="Pause")');
  assert.equal(await evaluate('window.siteProbe.builds.length'),shaderBuilds,'Resuming a shader rebuilt its source');
  const shaderStop=await stopPoint();
  assert(shaderStop,'A running shader has no Stop control');
  await controls.click(shaderStop.x,shaderStop.y);
  await waitFor('window.siteProbe.visible.includes("Stopped.") && window.colorProbe.some(item=>item.text.trim()==="Build shader")');
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:shaderStop.x,y:shaderStop.y});
  await pause(800);
  assert(!await evaluate('window.colorProbe.some(item=>item.text==="Stop (Shift+F5)")'),'A stopped shader still exposes Stop');
  await capture('studio-shader-idle-controls');
  console.log('Program and shader toolbars pause, resume without rebuilding, and hide Stop when idle.');
}
