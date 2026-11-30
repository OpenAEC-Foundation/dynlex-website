import assert from 'node:assert/strict';

export async function studioMenu(controls,menu,item) {
  await controls.chooseMenuItem(menu,item);
}

export async function resizeStudio({command,waitFor},width,height,mobile=false) {
  await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  await waitFor(`window.colorProbeViewport?.width===${width} && window.colorProbeViewport.height===${height}`);
}

export function sourceHeaderProbe(filename=null) {
  const match=filename===null ? '/\\.dl(?: · Read only)?$/.test(item.text.trim())' : 'item.text.trim()==='+JSON.stringify(filename);
  return `(() => {
    const file=window.colorProbe.find(item=>${match} && item.x<innerWidth*0.75);
    if(!file)return null;
    return {file,icons:window.iconProbe.filter(item=>Math.abs(item.y-file.y)<12 && item.x<(innerWidth<900?innerWidth:innerWidth*0.8)).sort((a,b)=>a.x-b.x)};
  })()`;
}

export async function verifyStudioSourceHeader({evaluate},commands) {
  const bar=await evaluate(sourceHeaderProbe());
  assert(bar,'Studio has no source header');
  assert.equal(bar.icons.length,4+commands,'Studio commands must share the navigation and Search row');
  const duplicates=await evaluate(`(() => {
    const tabs=window.colorProbe.find(item=>item.text.trim()==='Program');
    return ['Run','Debug'].map(caption=>window.colorProbe.filter(item=>item.text.trim()===caption && item.y<tabs.y).length);
  })()`);
  assert.deepEqual(duplicates,[1,1],'The app bar retained duplicate execution buttons beside its menus');
  return bar;
}

export async function studioCommand({controls,command,evaluate,waitFor},caption) {
  await controls.revealText('Program',200);
  const bar=await evaluate(sourceHeaderProbe());
  const positions={Run:4,Pause:4,Debug:5,Stop:5,'Reset time':6,'Step over':6,'Step into':7,'Step out':8};
  const point=bar?.icons[positions[caption]];
  assert(point,'The source header must expose '+caption);
  const titles={Run:['Run','Resume','Build shader'],Pause:['Pause'],Debug:['Debug'],Stop:['Stop (Shift+F5)'],'Reset time':['Reset time'],'Step over':['Step over (F10)'],'Step into':['Step into (F11)'],'Step out':['Step out (Shift+F11)']};
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
  await waitFor(`window.colorProbe.some(item=>${JSON.stringify(titles[caption])}.includes(item.text.trim()) && item.y>${point.y+10} && item.y<${point.y+110})`);
  return point;
}

export async function studioToolbar(context,caption) {
  const point=await studioCommand(context,caption);
  await context.controls.click(point.x,point.y);
}

export async function sourceToolbar({controls,command,evaluate,waitFor},filename,action) {
  await controls.revealText(filename);
  const captions={Back:'Go back (Alt+Left)','Main file':'Main file',Outline:'Outline (Ctrl+Shift+O)',Find:'Find (Ctrl+F)'};
  const positions={Back:0,'Main file':1,Outline:2,Find:3};
  const bar=await evaluate(sourceHeaderProbe(filename));
  const point=bar?.icons[positions[action]];
  assert(point,'The source header must expose '+action);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
  await waitFor(`window.colorProbe.some(item=>item.text.trim()===${JSON.stringify(captions[action])})`);
  await controls.click(point.x,point.y);
}

export async function openSourceContext({controls,command,waitFor},text) {
  const {x,y}=await controls.revealText(text);
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'right',buttons:2,clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'right',buttons:0,clickCount:1});
  await waitFor('window.colorProbe.some(item=>item.text.trim()==="Go to definition (F12)")');
}

export async function sourceContextDefinition(context,text) {
  await openSourceContext(context,text);
  const {controls}=context;
  await controls.clickText('Go to definition (F12)');
}
