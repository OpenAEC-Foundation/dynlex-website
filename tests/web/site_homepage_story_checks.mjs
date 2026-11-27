import assert from 'node:assert/strict';
import {verifySourceDefinition,verifySourceHover} from './editor_feature_checks.mjs';

export async function verifyHomepageStory({command,evaluate,waitFor,controls,capture}) {
  const {clickNavigation,clickText,revealText,key}=controls;
  const resize=async metrics=>{
    await evaluate('void (window.beforeComparisonResize=window.colorProbe)');
    await command('Emulation.setDeviceMetricsOverride',metrics);
    await waitFor(`innerWidth===${metrics.width} && document.querySelector('canvas').width===${metrics.width*metrics.deviceScaleFactor} && window.colorProbe!==window.beforeComparisonResize`);
  };
  await command('Page.navigate',{url:await evaluate('new URL("/index.html",location.href).href')});
  await waitFor('window.siteProbe?.paints>2 && window.colorProbe.some(item=>item.text==="Speed")');
  await clickNavigation('Speed');
  await revealText('108.595 ms');
  await revealText('113.870 ms');
  await capture('homepage-performance');
  await revealText('6.556 s');
  await capture('homepage-python-performance');
  await revealText('Ten squares, rendered by the DynLex code in this site. Drawing bodies shown; window and frame setup are omitted in both examples. The OpenGL example uses its older immediate-mode API.');
  await capture('homepage-graphics');
  await resize({width:390,height:844,deviceScaleFactor:2,mobile:true});
  await clickNavigation('Speed');
  await revealText('113.870 ms');
  await capture('homepage-native-phone');
  await revealText('6.556 s');
  await capture('homepage-python-phone');
  await revealText('glBegin(GL_QUADS);');
  await capture('homepage-opengl-phone');
  await revealText('Ten squares, rendered by the DynLex code in this site. Drawing bodies shown; window and frame setup are omitted in both examples. The OpenGL example uses its older immediate-mode API.');
  await capture('homepage-graphics-phone');
  await resize({width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await clickText('Inspect the drawing source');
  await waitFor('location.pathname === "/source/index.html" && location.hash === "#drawing"');
  await revealText('import benchmarks.dl');
  await capture('homepage-drawing-source');
  await clickNavigation('DynLex');
  await waitFor('location.pathname === "/index.html"');
  await clickText('Inspect and edit this site');
  await verifyWebsiteSource({command,evaluate,waitFor,controls,capture});
}

export async function verifyWebsiteSource({command,evaluate,waitFor,controls,capture}) {
  const {clickText,revealText,key}=controls;
  await waitFor('["/source/","/source/index.html"].includes(location.pathname)');
  const snapshot=await evaluate(`fetch(new URL(${JSON.stringify('assets/website-project.json')},document.querySelector('script[type="module"]').src.replace('platform/start.js',''))).then(response=>response.json())`);
  assert(snapshot.files['site/pages/home.dl'].includes('Human words.'),'Inspection did not publish the actual homepage.');
  for (const tab of ['Page','Style','Data','Draw','Games']) {
    await evaluate('window.beforeSourceTabPaint=window.colorProbe');
    await clickText(tab);
    await waitFor('window.colorProbe!==window.beforeSourceTabPaint');
    await revealText('import');
    await waitFor('window.colorProbe.some(item=>item.text.trim()==="import" && Math.abs(item.ink[0]-item.ink[1])>0.05)',{timeout:2000});
    await capture('source-colored-'+tab.toLowerCase());
  }
  await clickText('Data');
  await clickText('import');
  await key('KeyA','a',65,2);
  const edited='# Edited in the website inspector\nimport lib/std.dl\nprint line 7';
  await command('Input.insertText',{text:edited});
  await waitFor(`document.querySelector('textarea').value===${JSON.stringify(edited)}`);
  // Inspecting the drawing imports the complete UI and game model. Allow its
  // in-flight analysis to finish before querying the newly edited small file.
  await waitFor('window.siteProbe.diagnostics.some(result=>result.uri.endsWith("/site/home/benchmarks.dl") && result.diagnostics.length===0)',{timeout:120000});
  await verifySourceDefinition({command,evaluate,waitFor,key,capture,source:edited,line:2,column:0,filename:'string.dl',name:'website-source'});
  await verifySourceHover({command,evaluate,waitFor,key,capture,source:edited,name:'website-source'});
  await clickText('Save edited file');
  await waitFor(`window.siteProbe.downloads.some(item=>item.content===${JSON.stringify(edited)})`);
  const saved=await evaluate('window.siteProbe.downloads.at(-1)');
  assert(saved.name.includes('benchmarks.dl'),'Saving exported a different source tab.');
  await revealText('# Edited in the website inspector');
  await capture('homepage-source-edited');
  await clickText('Page');
  await revealText('import');
  await waitFor('window.siteProbe.visible.some(text=>text.includes("Human words."))');
  await capture('homepage-source');
  console.log('The homepage shows recorded benchmark graphs and graphics; its real DynLex source is editable and downloadable.');
}
