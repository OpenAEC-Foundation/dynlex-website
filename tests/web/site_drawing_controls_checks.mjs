import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';

export async function verifyDrawingControls({command,evaluate,waitFor,controls,capture}) {
  const header=`(() => {
    const file=window.colorProbe.find(item=>item.text.trim()==='squares.dl');
    if(!file)return null;
    return {file,icons:window.iconProbe.filter(item=>Math.abs(item.y-file.y)<12).sort((a,b)=>a.x-b.x)};
  })()`;
  for(const width of [1280,390,320,1280]) {
    await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700});
    await waitFor(`innerWidth===${width} && document.querySelector('canvas').width===${width}`);
    await controls.revealText('Inspect the drawing source');
    await waitFor('window.siteProbe.squareVertices===60',{timeout:120000});
    const bar=await evaluate(header);
    assert(bar,'The drawing has no source header');
    assert.equal(bar.icons.length,5,'Navigation, Search and Run must occupy one header row');
    assert(!await evaluate('window.colorProbe.some(item=>["Run","Stop","Live"].includes(item.text.trim()))'),'The drawing retained its separate execution bar');
    assert(bar.icons.at(-1).x>bar.icons.at(-2).x,'Run must follow Search');
    await capture('drawing-header-'+width);
  }
  const bar=await evaluate(header),run=bar.icons.at(-1);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:run.x,y:run.y});
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Run drawing")');
  await controls.click(bar.file.x+60,bar.file.y+55);
  await controls.key('KeyA','a',65,2);
  const source='drawing:\n    loop index from 0 to 3:\n        draw square index in the frame across the bounds\n';
  await command('Input.insertText',{text:source});
  await waitFor(`document.querySelector('textarea').value===${JSON.stringify(source)}`);
  await waitFor('window.siteProbe.squareVertices===18',{timeout:120000});
  await capture('drawing-live-three');
  const output=await evaluate('window.siteProbe.programOutput.length');
  const current=await evaluate(header),button=current.icons.at(-1);
  await controls.click(button.x,button.y);
  await waitFor(`window.siteProbe.programOutput.length>${output} && (${header})?.icons.at(-1)?.ink[2]<0.1`,{timeout:120000});
  const completed=await evaluate('window.siteProbe.builds.length');
  await pause(1000);
  assert.equal(await evaluate('window.siteProbe.builds.length'),completed,'The drawing repeatedly compiles an unchanged draft');
  console.log('Icon-only drawing commands share the Search row at desktop and phone widths; live editing and the Run icon execute the source.');
}
