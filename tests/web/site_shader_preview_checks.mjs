import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';

const bounds = 'window.siteProbe.previewBounds';
const nativeFullscreen = 'document.fullscreenElement===document.querySelector("main")';
const near = (axis,value)=>`Math.abs(${bounds}?.${axis}-(${value}))<2`;

async function resizePreview({command,evaluate},horizontal,vertical) {
  const original=await evaluate(bounds);
  const press={x:Math.floor(original.x+original.width-12),y:Math.floor(original.y+original.height-12)};
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...press});
  await command('Input.dispatchMouseEvent',{type:'mousePressed',...press,button:'left',buttons:1,clickCount:1});
  const end={x:press.x+horizontal,y:press.y+vertical};
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...end,buttons:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',...end,button:'left',clickCount:1});
  return original;
}

async function measureMotion({command,evaluate}, clip) {
  const shot=async()=>(await command('Page.captureScreenshot',{format:'png',clip})).data;
  const before=await shot();
  await pause(1500);
  const after=await shot();
  return evaluate(`(async()=>{
    async function pixels(data) {
      const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+data)).blob());
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');
      ctx.drawImage(bitmap,0,0);
      return ctx.getImageData(0,0,bitmap.width,bitmap.height);
    }
    const [a,b]=await Promise.all([${JSON.stringify(before)},${JSON.stringify(after)}].map(pixels));
    function changedBetween(first,last) {
      let changed=0,total=0;
      for(let y=Math.max(5,Math.floor(a.height*first));y<Math.floor(a.height*last);y++) {
        for(let x=10;x<a.width-30;x++) {
          const i=(y*a.width+x)*4;
          const difference=Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2]);
          changed+=difference>=6;
          total++;
        }
      }
      return changed/total;
    }
    return {sky:changedBetween(0,0.10),land:changedBetween(0.45,0.92)};
  })()`);
}

export async function verifyCanyonPreview({command,evaluate,waitFor,controls,capture}) {
  await command('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
  await waitFor(`innerHeight===1000 && ${near("height",180)}`);
  const builds=await evaluate('window.siteProbe.builds.length');
  const original=await resizePreview({command,evaluate},-165,32);
  await waitFor(`${near("width",original.width-165)} && ${near("height",212)}`);

  await controls.clickText('Size');
  async function replaceField(label,replacement) {
    const position=await controls.revealText(label);
    const field=await evaluate(`window.colorProbe.find(point=>/^\\d+$/.test(point.text.trim())
      && point.x>${position.x}+20 && Math.abs(point.y-${position.y})<14)`);
    assert(field,`Missing dimension field for ${label}`);
    await controls.click(field.x,field.y);
    await controls.key('KeyA','a',65,2);
    await command('Input.insertText',{text:String(replacement)});
  }
  await replaceField('Width (px)',560);
  await replaceField('Height (px)',224);
  await controls.clickText('Apply');
  await waitFor(`${near("width",560)} && ${near("height",224)}`);

  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  const clip=await evaluate(`({...(${bounds}),scale:1})`);
  const firstMotion=await measureMotion({command,evaluate},clip);
  assert(firstMotion.sky>0.08,`Cloud drift should be visible in the small preview: ${JSON.stringify(firstMotion)}`);
  assert(firstMotion.land>0.35,`The terrain should visibly pass below the camera: ${JSON.stringify(firstMotion)}`);
  await pause(4500);
  const laterMotion=await measureMotion({command,evaluate},clip);
  assert(laterMotion.land>0.35,`The flyover should keep moving after its opening: ${JSON.stringify(laterMotion)}`);

  await controls.clickText('Full screen');
  await waitFor(nativeFullscreen);
  await waitFor(`${near("width","innerWidth")} && ${near("height","innerHeight")}`);
  await capture('canyon-fullscreen');
  await controls.clickText('Exit full screen');
  await waitFor(`!(${nativeFullscreen}) && ${near("width",560)} && ${near("height",224)}`);

  await controls.clickText('Full screen');
  await waitFor(nativeFullscreen);
  await controls.key('Escape','Escape',27);
  await waitFor(`!(${nativeFullscreen}) && ${near("width",560)} && ${near("height",224)}`);
  await controls.clickText('Size');
  await controls.clickText('Reset size');
  await waitFor(`${near("width",original.width)} && ${near("height",180)}`);
  assert.equal(await evaluate('window.siteProbe.builds.length'),builds,'Resizing or full screen rebuilt the shader');
  console.log('Canyon Rim visibly animates in Studio and preserves its shader across drag, exact sizing and full screen.');
}

export async function verifyPaperBurnPreview({command,evaluate,waitFor,controls,capture}) {
  await command('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
  await waitFor(`innerHeight===1000 && ${near('height',180)}`);
  const builds=await evaluate('window.siteProbe.builds.length');
  const original=await resizePreview({command,evaluate},-155,46);
  await waitFor(`${near('width',original.width-155)} && ${near('height',226)}`);
  await capture('paper-burn-studio');
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  const clip=await evaluate(`({...(${bounds}),scale:1})`);
  const motion=await measureMotion({command,evaluate},clip);
  assert(motion.land>0.02,`The paper and fire should animate in the resized pane: ${JSON.stringify(motion)}`);
  await controls.clickText('Full screen');
  await waitFor(`${nativeFullscreen} && ${near('width','innerWidth')} && ${near('height','innerHeight')}`);
  await capture('paper-burn-fullscreen');
  await controls.key('Escape','Escape',27);
  await waitFor(`!(${nativeFullscreen}) && ${near('height',226)}`);
  assert.equal(await evaluate('window.siteProbe.builds.length'),builds,'Resizing or full screen rebuilt Paper Burn');
  console.log('Paper Burn loaded its assets, opened in Studio, and animated in the resized pane and fullscreen.');
}
