import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {clickHomepageShader} from './site_home_interaction_checks.mjs';
import {verifyDrawingControls} from './site_drawing_controls_checks.mjs';

export async function verifyVisualRepairs({command,evaluate,waitFor,controls,capture,origin}) {
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await command('Page.navigate',{url:origin+'/index.html'});
  await waitFor('window.siteProbe?.heroFrames>=1 && window.colorProbe.some(item=>item.text==="Try DynLex")');
  await clickHomepageShader({evaluate,controls},-1);
  await waitFor('window.siteProbe.terrainVertices?.length===12');
  await pause(1800);
  await capture('terrain-sky');
  console.log('Terrain sky triangle: '+JSON.stringify(await evaluate('window.siteProbe.terrainVertices')));
  const screenshot=await command('Page.captureScreenshot',{format:'png'});
  const color=await evaluate(`(async()=>{
    const image=await createImageBitmap(await (await fetch('data:image/png;base64,${screenshot.data}')).blob());
    const canvas=new OffscreenCanvas(image.width,image.height),context=canvas.getContext('2d');
    context.drawImage(image,0,0);
    return Array.from(context.getImageData(80,110,1,1).data);
  })()`);
  console.log('Terrain sky pixel: '+JSON.stringify(color));
  assert(color[2]>60 && color[2]>color[0]*1.2,'The terrain sky is missing its blue atmosphere');
  for(const width of [1920,390]) {
    await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700});
    await waitFor(`innerWidth===${width} && document.querySelector('canvas').width===${width}`);
    const footer=await controls.revealText('Asset attributions');
    const shot=await command('Page.captureScreenshot',{format:'png'});
    const pixels=await evaluate(`(async()=>{
      const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,${shot.data}')).blob());
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
      return [1,innerWidth-2].map(x=>Array.from(ctx.getImageData(x,${Math.round(footer.y)},1,1).data));
    })()`);
    await capture('footer-'+width);
    assert.deepEqual(pixels,[[42,42,50,255],[42,42,50,255]],'Footer background does not cover both viewport edges');
  }
  await verifyDrawingControls({command,evaluate,waitFor,controls,capture});
}
