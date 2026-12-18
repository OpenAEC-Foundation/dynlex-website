import assert from 'node:assert/strict';
import {verifySourceLineCommit} from './source_commit_checks.mjs';
import {verifyStudioDebugger} from './studio_debugger_checks.mjs';
import {verifyStudioGeometry,verifyStudioShell} from './studio_layout_checks.mjs';
import {studioMenu,studioToolbar} from './studio_controls.mjs';
import {verifyRunControls} from './studio_run_controls_checks.mjs';
import {verifyVisualRepairs} from './site_visual_repair_checks.mjs';
import {verifyInlineExecution} from './site_inline_execution_checks.mjs';
import {verifyDrawingControls} from './site_drawing_controls_checks.mjs';
import {verifyStudioProject} from './studio_project_checks.mjs';
import {verifyContextualEditorActions,verifyDebugLibrarySource,verifyContextualInstances,verifyImportedSourceAfterImportError} from './source_context_checks.mjs';
import {verifyLibraryDirectory} from './library_directory_checks.mjs';
import {browserRelease as release} from './release_fixture.mjs';
import {compilerPath} from '../../scripts/dependencies.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { verifySourceCompletion, verifySourcePaste, verifySourceDefinition, verifySourceHover, verifySourceInspection, verifySourceFixes, verifySourceCallColor, verifySourceCallColors, verifySourceNavigationAppearance } from './editor_feature_checks.mjs';
import {canvasControls} from './canvas_controls.mjs';
import {verifySourceSearch} from './source_search_checks.mjs';
import {verifyFarmPage} from './site_farm_page_checks.mjs';
import {profileFarmWalk} from './site_farm_frame_profile.mjs';
import {verifyFarmRestore} from './site_farm_restore_checks.mjs';
import {verifyFarmWeather} from './site_farm_weather_checks.mjs';
import {verifyIdeTheme} from './site_theme_checks.mjs';
import {verifyRiverInspection} from './site_river_inspection_checks.mjs';
import {verifyHomeShader, verifyMobileSwipe, verifyResponsiveHome, clickHomepageShader} from './site_home_interaction_checks.mjs';
import {verifyHomepageStory,verifyWebsiteSource} from './site_homepage_story_checks.mjs';
import {verifyContextLoss} from './site_context_loss_checks.mjs';
import {verifyCanyonPreview,verifyPaperBurnPreview} from './site_shader_preview_checks.mjs';

const directory = path.resolve(process.argv[2] || 'build/site');
const graphicsMode = process.argv[3] || 'system';
const farmProfiling = Boolean(process.env.DYNLEX_FARM_PROFILE || process.env.DYNLEX_FARM_PROFILE_ONLY);
const assetBase = process.argv[4] || '/';
assert(['system', 'webgpu', 'webgl-no-adapter', 'webgl-no-api'].includes(graphicsMode));
assert(assetBase.startsWith('/') && assetBase.endsWith('/'));
const { fonts } = JSON.parse(await fs.readFile(path.join(directory, 'application.json'), 'utf8'));
const pagePaths = new Set(['/', '/install.sh']);
for (const page of JSON.parse(await fs.readFile(path.join(directory, 'routes.json'), 'utf8'))) {
  pagePaths.add(page.path); pagePaths.add(page.path.slice(0, page.path.lastIndexOf('/') + 1));
}
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'dynlex-ui-chrome-'));
await fs.mkdir('.cache', { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.zip': 'application/zip',
  '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer(async (request, response) => {
  try {
    if (request.url === '/__tests__/workers.mjs') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(await fs.readFile(new URL('./site_worker_checks.mjs', import.meta.url)));
      return;
    }
    if (request.url === '/__tests__/delayed-worker.mjs') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(await fs.readFile(new URL('./fixtures/delayed-worker.mjs', import.meta.url)));
      return;
    }
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const asset = pathname.startsWith(assetBase);
    const library=pathname==='/libraries/index.json'||/^\/libraries\/[a-z][a-z0-9-]*\/[a-f0-9]{64}\.zip$/.test(pathname);
    if (!asset && !library && !pagePaths.has(pathname)) throw new Error('Unversioned asset request');
    const filename = path.resolve(directory, library ? '.'+pathname : asset ? pathname.slice(assetBase.length) : '.' + pathname);
    if (!filename.startsWith(directory + '/') && filename !== directory) throw new Error('Path');
    const resolved = (await fs.stat(filename)).isDirectory() ? path.join(filename, 'index.html') : filename;
    response.setHeader('Content-Type', mime[path.extname(resolved)] || 'application/octet-stream');
    response.end(await fs.readFile(resolved));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const chrome = spawn(process.env.CHROME || 'google-chrome', [
  ...(process.env.DYNLEX_BACKGROUND_BROWSER && !process.env.DYNLEX_FARM_PROFILE_HEADLESS ? ['--ozone-platform=x11'] : ['--headless=new']),
  ...(graphicsMode === 'webgpu' ? ['--enable-gpu', '--enable-unsafe-webgpu',
    '--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader',
    '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface'] : []),
  ...(graphicsMode.startsWith('webgl-') ? ['--use-gl=angle', '--use-angle=swiftshader'] : []),
  '--mute-audio', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
], { detached: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, WAYLAND_DISPLAY: '', WAYLAND_SOCKET: '' } });
let stderr = ''; chrome.stderr.on('data', data => { stderr += data; });
let socket;
try {
  const installer = await fetch(`http://127.0.0.1:${server.address().port}/install.sh`);
  assert.equal(installer.status, 200, 'The advertised installer is missing from the website build.');
  assert.equal(await installer.text(), await fs.readFile(compilerPath('scripts/install_release.sh'), 'utf8'));
  let port;
  for (let count = 0; count < 150; count++) {
    try { port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; }
    catch { await pause(100); }
  }
  assert(port, `Chrome did not start: ${stderr}`);
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json());
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let sequence = 0; const pending = new Map(), errors = [], downloadEvents = [];
  let intercept;
  const traceEvents=[];let traceComplete=false;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const operation = pending.get(message.id); pending.delete(message.id);
      if (message.error) operation.reject(new Error(message.error.message)); else operation.resolve(message.result);
    } else if (message.method === 'Tracing.dataCollected') traceEvents.push(...message.params.value);
    else if (message.method === 'Browser.downloadWillBegin') downloadEvents.push(message.params);
    else if (message.method === 'Tracing.tracingComplete') traceComplete=true;
    else if (message.method === 'Fetch.requestPaused') {
      intercept(message.params).catch(error => errors.push(String(error)));
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails); console.error('Browser runtime exception:',JSON.stringify(message.params.exceptionDetails));
    }
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const detail=message.params.args.map(arg => arg.description || arg.value);
      errors.push(detail); console.error('Browser console error:',JSON.stringify(detail));
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.args[0]?.value === 'DynLex:') {
      console.log('DynLex program output:',message.params.args.slice(1).map(arg=>arg.description||arg.value).join(' '));
    }
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const waitFor = async (expression,{timeout=30000}={}) => {
    const deadline=Date.now()+timeout;
    while (Date.now()<deadline) {
      assert.equal(errors.length, 0, JSON.stringify(errors));
      if (await evaluate(expression)) return;
      await pause(100);
    }
    const screenshot = await command('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(`.cache/site-failed-${graphicsMode}.png`, Buffer.from(screenshot.data, 'base64'));
    throw new Error(`Timed out: ${expression}\n${await evaluate('JSON.stringify({text:document.body.innerText,drawn:window.siteProbe.texts.slice(-20),preview:window.siteProbe.previewBounds,viewport:[innerWidth,innerHeight],language:window.siteProbe.languageMessages.slice(-12).map(message=>({method:message.method,uri:message.params?.textDocument?.uri})),diagnostics:window.siteProbe.diagnostics.slice(-2),source:document.querySelector("textarea")?.value,pauses:window.siteProbe.debugEvents})')}\n${stderr}`);
  };
  const reloadStudioWithMotion = async () => {
    await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    const loaded = await evaluate('performance.timeOrigin');
    await command('Page.reload');
    await waitFor(`performance.timeOrigin > ${loaded} && Boolean(window.siteProbe)`);
  };
  await command('Runtime.enable'); await command('Page.enable');
  await command('Browser.setDownloadBehavior', { behavior: 'deny' });
  const downloads = [];
  intercept = async ({ requestId, request }) => {
    const headers = [{ name: 'Access-Control-Allow-Origin', value: '*' }];
    let body;
    if (request.url.startsWith('https://api.github.com/')) {
      headers.push({ name: 'Content-Type', value: 'application/json' }); body = JSON.stringify(release);
    } else {
      downloads.push(request.url); body = 'Test package; downloads are denied in this private browser.\n';
      headers.push({ name: 'Content-Disposition', value: 'attachment; filename="test-package.deb"' });
    }
    await command('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: headers,
      body: Buffer.from(body).toString('base64') });
  };
  await command('Fetch.enable', { patterns: [{ urlPattern: 'https://api.github.com/*' }, { urlPattern: 'https://downloads.invalid/*' }] });
  await command('Emulation.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
    userAgentMetadata: { brands: [{ brand: 'Chromium', version: '140' }],
      fullVersionList: [{ brand: 'Chromium', version: '140.0.0.0' }], platform: 'Linux',
      platformVersion: '6.0.0', architecture: 'x86', model: '', mobile: false, bitness: '64', wow64: false }
  });
  await command('Page.addScriptToEvaluateOnNewDocument', { source: await fs.readFile(new URL('./fixtures/ui-color-probe.js', import.meta.url), 'utf8') });
  await command('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.siteProbe = { debugEvents: [], paints: 0, api: '', texts: [], visible: [], diagnostics: [], completions: [], compilations: [], builds: [], downloads: [], programOutput: '', pictures: [], farmDraws: [], farmFrames: [], farmTimings: [], glDraws: 0, farmClouds: [], farmWeather: [], farmMeshUploads: 0, nonPrintingBudgetPrograms: 0, heroFrames: 0, riverTitle: null };
    window.siteProbe.projectWrites = [];
    window.siteProbe.languageMessages = [];
    window.siteProbe.languageReplies = [];
    const storeProject = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key,value) {
      const result = storeProject.call(this,key,value);
      if(key==='dynlex-studio-program-project') window.siteProbe.projectWrites.push(value);
      return result;
    };
    if (${JSON.stringify(farmProfiling)}) {
      const requestFrame = window.requestAnimationFrame.bind(window);
      window.siteProbe.nativeFrame=requestFrame;
      window.requestAnimationFrame = callback => {
        const queued=performance.now();
        return requestFrame(timestamp => {
          const before = window.siteProbe.farmFrames.length, start = performance.now();
          callback(timestamp);
          let gpuWaitMs=0;
          if (${JSON.stringify(Boolean(process.env.DYNLEX_FARM_GPU_WAIT))} && window.siteProbe.sampling && window.siteProbe.gl) {
            const beforeWait=performance.now();window.siteProbe.gl.finish();gpuWaitMs=performance.now()-beforeWait;
          }
          if (window.siteProbe.sampling && window.siteProbe.farmTimings.length < 4096)
            window.siteProbe.farmTimings.push({timestamp,cpuMs:performance.now()-start,rendered:window.siteProbe.farmFrames.length>before,visible:window.siteProbe.farmBounds!==null,gpuWaitMs,glDraws:window.siteProbe.glDraws,queuedMs:start-queued});
          window.siteProbe.glDraws=0;
        });
      };
    }
    const instantiate = WebAssembly.instantiate.bind(WebAssembly);
    WebAssembly.instantiate = function(bytes, imports, ...args) {
      const env = imports?.env;
      if (env?.ui_text_mask) {
        window.siteProbe.applicationInstances=(window.siteProbe.applicationInstances??0)+1;
        const present=env.ui_present;
        env.ui_present=(...args)=>{const result=present(...args);window.siteProbe.presentations=(window.siteProbe.presentations??0)+1;return result;};
        const begin = env.ui_begin, mask = env.ui_text_mask;
        const decoder = new TextDecoder();
        const copy = env.ui_copy;
        env.ui_copy = (pointer,count) => {
          window.siteProbe.copiedText=decoder.decode(new Uint8Array(env.__linear_memory.buffer,pointer,count));
          return copy(pointer,count);
        };
        const registered = ${JSON.stringify(fonts)}, openFont = env.ui_open_font, faces = new Map();
        env.ui_open_font = (surface, pointer, size, ...args) => {
          const resource = openFont(surface, pointer, size, ...args);
          const bytes = new Uint8Array(env.__linear_memory.buffer, pointer);
          const path = decoder.decode(bytes.subarray(0, bytes.indexOf(0)));
          const index = registered.findIndex(font => font.path === path);
          faces.set(resource, { index, size, weight: registered[index].weight });
          return resource;
        };
        const farm = new Set(), textures = new Set(), previews = new Set(), draws = env.ui_shader_draws, frame = env.ui_shader_frame;
        const triangles = env.ui_triangles;
        const vertexBuffer=env.ui_shader_vertex_buffer,uniform=env.ui_shader_uniform;
        env.ui_shader_vertex_buffer=(surface,shader,pass,slot,pointer,count)=>{
          if(pass===0 && slot===0 && count>48) window.siteProbe.terrainVertices=Array.from(new Float32Array(env.__linear_memory.buffer,pointer,12));
          if(pass===50 && slot===0) window.siteProbe.farmMeshUploads++;
          if(pass===50 && slot===2) {
            const data=new DataView(env.__linear_memory.buffer,pointer,count);let clouds=0;
            for(let offset=0;offset<count;offset+=176) if(data.getUint32(offset+160,true)===3) clouds++;
            window.siteProbe.farmClouds.push(clouds);
          }
          return vertexBuffer(surface,shader,pass,slot,pointer,count);
        };
        env.ui_shader_uniform=(surface,shader,pass,group,binding,scalar,rows,columns,pointer,count)=>{
          if(${JSON.stringify(farmProfiling)} && pass===50 && binding===0) window.siteProbe.farmCamera=Array.from(new Float32Array(env.__linear_memory.buffer,pointer,count/4));
          if(pass===50 && binding===16)
            window.siteProbe.farmWeather.push(new DataView(env.__linear_memory.buffer,pointer,count).getFloat32(0,true));
          return uniform(surface,shader,pass,group,binding,scalar,rows,columns,pointer,count);
        };
        env.ui_shader_draws = (surface, shader, pass, data, count) => {
          if (pass === 50) { farm.add(shader); window.siteProbe.farmDraws.push({shader,count}); }
          return draws(surface,shader,pass,data,count);
        };
        env.ui_shader_frame = (surface,shader,width,height) => {
          const texture = frame(surface,shader,width,height);
          if (farm.has(shader)) { textures.add(texture); window.siteProbe.farmFrames.push({shader,width,height}); }
          else if (location.pathname === '/' || location.pathname === '/index.html') window.siteProbe.heroFrames++;
          else if (location.pathname.startsWith('/ide/')) previews.add(texture);
          return texture;
        };
        env.ui_triangles = (surface,pointer,count,texture,x,y,width,height) => {
          if (texture===0 && count>=3 && count%3===0) {
            const v=new Float32Array(env.__linear_memory.buffer,pointer,count*8);
            const amber=[245,183,60].map(channel=>Math.pow((channel/255+0.055)/1.055,2.4));
            if(Array.from({length:count},(_,i)=>i*8).every(i=>amber.every((c,j)=>Math.abs(v[i+4+j]-c)<0.0001)))
              window.siteProbe.drawingVertices=count;
          }
          if ((textures.has(texture) || previews.has(texture)) && count > 0) {
            const vertices = new Float32Array(env.__linear_memory.buffer,pointer,count * 8);
            let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
            for(let index=0;index<vertices.length;index+=8) {
              left=Math.min(left,vertices[index]);right=Math.max(right,vertices[index]);
              top=Math.min(top,vertices[index+1]);bottom=Math.max(bottom,vertices[index+1]);
            }
            if (textures.has(texture)) window.siteProbe.farmViewport={x:left,y:top,width:right-left,height:bottom-top};
            left=Math.max(left,x,0);right=Math.min(right,x+width,innerWidth);
            top=Math.max(top,y,0);bottom=Math.min(bottom,y+height,innerHeight);
            if(right>left && bottom>top) {
              const bounds={x:left,y:top,width:right-left,height:bottom-top};
              if (textures.has(texture)) window.siteProbe.farmBounds=bounds;
              else window.siteProbe.previewBounds=bounds;
            }
          }
          return triangles(surface,pointer,count,texture,x,y,width,height);
        };
        const picture = env.ui_open_picture;
        env.ui_open_picture = (surface,view,image,done,pointer,count) => {
          window.siteProbe.pictures.push(decoder.decode(new Uint8Array(env.__linear_memory.buffer,pointer,count)));
          return picture(surface,view,image,done,pointer,count);
        };
        env.ui_begin = (...args) => {
          window.siteProbe.visible = [];
          window.siteProbe.farmBounds = null;
          window.siteProbe.previewBounds = null;
          return begin(...args);
        };
        env.ui_text_mask = (font, pointer, count, ...args) => {
          const result = mask(font, pointer, count, ...args);
          if (result) {
            const text = decoder.decode(new Uint8Array(env.__linear_memory.buffer, pointer, count));
            window.siteProbe.visible.push(text);
            if (text === 'Wolf, sheep, and hay' && args[2] < 0 && args[4] > 0) {
              if (!window.siteProbe.riverTitle) {
                const {index,size,weight} = faces.get(font);
                const context = new OffscreenCanvas(1, 1).getContext('2d');
                context.font = weight + ' ' + size + 'px "DynLexUI' + index + '"';
                // Compare the actual glyph pixels with the DynLex mask's clip.
                window.siteProbe.riverTitle = { bottom: 0, descent: context.measureText(text).actualBoundingBoxDescent };
              }
              window.siteProbe.riverTitle.bottom = Math.max(window.siteProbe.riverTitle.bottom, args[4]);
            }
          }
          return result;
        };
      }
      return instantiate(bytes, imports, ...args);
    };
    const blobs = new Map();
    const objectUrl = URL.createObjectURL.bind(URL), revokeUrl = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => { const url = objectUrl(blob); blobs.set(url, blob); return url; };
    URL.revokeObjectURL = url => { blobs.delete(url); revokeUrl(url); };
    const download = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(...args) {
      const record = { name: this.download, href: this.href };
      window.siteProbe.downloads.push(record);
      if (blobs.has(this.href)) blobs.get(this.href).text().then(content => { record.content = content; });
      return download.apply(this, args);
    };
    const BrowserWorker = window.Worker;
    window.Worker = class extends BrowserWorker {
      postMessage(message, ...args) {
        if(message.type==='language' && message.payload.message) {
          const request=structuredClone(message.payload.message);
          window.siteProbe.languageMessages.push(request);
          this.languageRequests.set(message.id,request);
        }
        if(message.type==='language' && message.payload.message.method==='dynlex/readDocument' && window.siteProbe.holdSourceReply)
          this.delayedSources.add(message.id);
        if(message.type==='debug' && message.payload.command==='variables' && window.siteProbe.holdInspectorReply)
          this.delayedInspections.add(message.id);
        if (message.type === 'compile') window.siteProbe.compilations.push(message.payload.entry);
        // A traced loop reaches the output cap first. Compile this synthetic
        // non-printing program without tracing to exercise the real UI deadline.
        if (message.type === 'compile' && message.payload.sources[message.payload.entry].includes('# Execution budget test')) {
          window.siteProbe.nonPrintingBudgetPrograms++;
          message = {...message, payload: {...message.payload, traced: false}};
        }
        return super.postMessage(message, ...args);
      }
      constructor(...args) {
        super(...args);
        this.languageRequests=new Map();
        this.delayedInspections=new Set();
        this.delayedSources=new Set();
        this.addEventListener('message', event => {
          const {data}=event;
          if(this.languageRequests.has(data.id)) {
            window.siteProbe.languageReplies.push({request:this.languageRequests.get(data.id),response:data.result});
            this.languageRequests.delete(data.id);
          }
          if(this.delayedSources.delete(data.id)) {
            event.stopImmediatePropagation();
            window.siteProbe.delayedSources=(window.siteProbe.delayedSources??0)+1;
            setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data})),500);
            return;
          }
          if(this.delayedInspections.delete(data.id)) {
            event.stopImmediatePropagation();
            window.siteProbe.delayedInspections=(window.siteProbe.delayedInspections??0)+1;
            setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data})),500);
            return;
          }

          if (data.event?.type==='program-paused' || data.event?.type==='program-resumed') window.siteProbe.debugEvents.push(data.event);
          if (data.event?.output) window.siteProbe.programOutput += data.event.output;
          if (data.result?.status !== undefined) window.siteProbe.builds.push({
            status: data.result.status, stages: Object.keys(data.result.stages || {})
          });
          if (!Array.isArray(data.result)) return;
          for (const message of data.result) if (Array.isArray(message.result?.items))
            window.siteProbe.completions.push(message.result.items);
          for (const message of data.result) if (message.method === 'textDocument/publishDiagnostics')
            window.siteProbe.diagnostics.push(message.params);
        });
      }
    };
    for (const prototype of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype]) {
      const paintText = prototype.fillText;
      prototype.fillText = function(text, ...args) {
        window.siteProbe.texts.push(text); return paintText.call(this, text, ...args);
      };
    }
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
      const result = original.call(this, kind, ...args);
      if (kind === 'webgpu' || kind === 'webgl2') window.siteProbe.api = kind;
      if (kind === 'webgl2' && result) {
        if (${JSON.stringify(farmProfiling)}) {
          window.siteProbe.gl=result;
          for(const operation of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
            const draw=result[operation].bind(result);
            result[operation]=(...args)=>{window.siteProbe.glDraws++;return draw(...args);};
          }
        }
        const clear = result.clear.bind(result);
        result.clear = bits => { window.siteProbe.paints++; clear(bits); };
      }
      return result;
    };
    if (typeof GPUQueue !== 'undefined') {
      const submit = GPUQueue.prototype.submit;
      GPUQueue.prototype.submit = function(...args) { window.siteProbe.paints++; return submit.apply(this,args); };
    }
    if (${JSON.stringify(graphicsMode)}.startsWith('webgl-')) {
      Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true,
        get: () => ${graphicsMode === 'webgl-no-api' ? 'undefined' : '({ requestAdapter: async () => null })'} });
    }
  ` });
  await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  if (['canyon', 'paper-burn'].includes(process.env.DYNLEX_SITE_SCENARIO)) {
    await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  }
  const inspection=process.env.DYNLEX_SITE_SCENARIO==='river-inspection';
  await command('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${inspection?'/river-character-sheet.html':process.env.DYNLEX_SITE_SCENARIO==='source'?'/source/#drawing':(process.env.DYNLEX_SITE_SCENARIO==='farm'||process.env.DYNLEX_FARM_PROFILE_ONLY)?'/challenges/':'/'}` });
  await waitFor('window.siteProbe?.paints > 2');
  if(inspection) await waitFor('window.siteProbe.pictures.includes("assets/games/river/boat.webp")');
  await pause(1800);
  assert.equal(errors.length,0,JSON.stringify(errors));
  const capture = async name => {
    const result = await command('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(`.cache/site-${name}-${graphicsMode}.png`,Buffer.from(result.data,'base64'));
  };
  await capture(inspection?'river-character-desktop':'desktop');
  console.log(JSON.stringify(await evaluate('({title:document.title,api:window.siteProbe.api,paints:window.siteProbe.paints})')));
  const controls=canvasControls({command,evaluate,capture});
  const {click,key,clickText,clickVisibleText,clickNavigation,revealText}=controls;
  if (inspection) {
    await verifyRiverInspection({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'source') {
    await revealText('import ../packages/dynlex-ui/ui/vector_json.dl');
    await verifyWebsiteSource({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_FARM_PROFILE_ONLY) {
    await controls.clickText('Open the farm challenge →');
    await controls.clickText('Whole farm');
    await waitFor('window.siteProbe.farmBounds !== null');
    await waitFor('!window.siteProbe.visible.includes("Preparing the Farm…")');
    if(process.env.DYNLEX_FARM_TRACE) await command('Tracing.start',{categories:'devtools.timeline,cc,gpu,blink,benchmark',options:'record-as-much-as-possible'});
    await profileFarmWalk({command,evaluate,waitFor,controls,capture});
    if(process.env.DYNLEX_FARM_TRACE) {
      await command('Tracing.end');
      for(let attempt=0;attempt<300 && !traceComplete;attempt++) await pause(100);
      assert(traceComplete,'Chrome did not finish the requested trace');
      await fs.writeFile('.cache/farm-browser-trace.json',JSON.stringify({traceEvents}));
    }
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'inline-execution') {
    await verifyInlineExecution({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'drawing-controls') {
    await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await command('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/index.html`});
    await waitFor('window.siteProbe?.paints>2');
    await verifyDrawingControls({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'visual-repairs') {
    await verifyVisualRepairs({command,evaluate,waitFor,controls,capture,origin:`http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'run-controls') {
    await verifyRunControls({command,evaluate,waitFor,controls,capture,origin:`http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'hero') {
    await verifyResponsiveHome({command,evaluate,waitFor,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'discord') {
    // Observe new tabs without visiting Discord or leaving the editor.
    await evaluate(`window.siteProbe.opened = [];
      window.open = (...args) => window.siteProbe.opened.push(args)`);
    const checkDiscordLink = async clickLink => {
      const before = await evaluate('location.href');
      await clickLink();
      await waitFor('window.siteProbe.opened.length > 0');
      assert.deepEqual(await evaluate('window.siteProbe.opened.splice(0)'),
        [['https://dynlex.com/discord', '_blank', 'noopener,noreferrer']]);
      assert.equal(await evaluate('location.href'), before);
    };
    await checkDiscordLink(() => clickNavigation('Discord ↗'));
    await clickNavigation('Docs');
    await waitFor('location.pathname === "/wiki/index.html"');
    await checkDiscordLink(() => clickText('Stuck? Ask on Discord ↗'));
    await checkDiscordLink(() => clickText('Join our Discord ↗'));
    await clickNavigation('Studio');
    await waitFor('location.pathname === "/ide/index.html"');
    await checkDiscordLink(() => studioMenu(controls,'Help','Ask on Discord ↗'));
    console.log('Navigation, docs, footer and Studio Help open Discord in a separate tab.');
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'debugger') {
    await verifyStudioDebugger({command,evaluate,waitFor,controls,capture,origin:process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'studio-layout') {
    await command('Page.navigate',{url:(process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`)+'/ide/'});
    await verifyStudioGeometry({command,evaluate,waitFor,controls,capture});
    await verifyStudioShell({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'source-commit') {
    await verifySourceLineCommit({command,evaluate,waitFor,controls,capture,origin:process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'instances') {
    await verifyContextualInstances({command,evaluate,waitFor,controls,capture,origin:`http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'editor-context') {
    const context={command,evaluate,waitFor,controls,capture,origin:process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`};
    await verifyImportedSourceAfterImportError(context);
    await verifyContextualEditorActions(context);
    await verifyDebugLibrarySource(context);
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'project') {
    await verifyStudioProject({command,evaluate,waitFor,controls,capture,origin:process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`});
    await verifyContextualEditorActions({command,evaluate,waitFor,controls,capture,origin:process.env.DYNLEX_STUDIO_ORIGIN ?? `http://127.0.0.1:${server.address().port}`});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'libraries') {
    await verifyLibraryDirectory({command,evaluate,waitFor,controls,capture,origin:`http://127.0.0.1:${server.address().port}`,assetBase,downloadEvents});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'farm') {
    await verifyFarmPage({command,evaluate,waitFor,controls:canvasControls({command,evaluate,capture}),capture});
    await verifyFarmRestore({command,evaluate,waitFor,controls:canvasControls({command,evaluate,capture}),capture});
    await verifyFarmWeather({command,evaluate,waitFor,controls:canvasControls({command,evaluate,capture}),capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'canyon') {
    await waitFor('window.siteProbe.heroFrames > 0');
    const initialFrames=await evaluate('window.siteProbe.heroFrames');
    await clickHomepageShader({evaluate,controls},1);
    await waitFor(`window.siteProbe.heroFrames > ${initialFrames}`);
    await pause(500);
    await capture('canyon-homepage');
    await clickText('Edit this shader');
    await waitFor('new URLSearchParams(location.search).get("scene")==="canyon-rim"');
    await reloadStudioWithMotion();
    await waitFor('window.siteProbe.texts.some(text=>text.startsWith("Shader compiled in")) && window.siteProbe.previewBounds');
    await waitFor('window.siteProbe.diagnostics.filter(result=>result.uri.endsWith("/canyon-rim.dl")).at(-1)?.diagnostics.length===0');
    await capture('canyon-studio');
    await verifyCanyonPreview({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'paper-burn') {
    await waitFor('window.siteProbe.heroFrames > 0');
    const initialFrames=await evaluate('window.siteProbe.heroFrames');
    await clickHomepageShader({evaluate,controls},-1);
    await waitFor(`['paper-hearth.webp','paper-room.webp','paper-room-depth.webp'].every(asset=>
      performance.getEntriesByType('resource').some(entry=>entry.name.endsWith('/'+asset)))`);
    await waitFor(`window.siteProbe.heroFrames > ${initialFrames}`);
    await pause(600);
    await capture('paper-burn-homepage');
    await clickText('Edit this shader');
    await waitFor('new URLSearchParams(location.search).get("scene")==="paper-burn"');
    await reloadStudioWithMotion();
    await waitFor('window.siteProbe.texts.some(text=>text.startsWith("Shader compiled in")) && window.siteProbe.previewBounds');
    await waitFor('window.siteProbe.diagnostics.filter(result=>result.uri.endsWith("/paper-burn.dl")).at(-1)?.diagnostics.length===0');
    await verifyPaperBurnPreview({command,evaluate,waitFor,controls,capture});
  } else if (process.env.DYNLEX_SITE_SCENARIO === 'homepage') {
    await verifyHomeShader({command,evaluate,waitFor});
    await verifyResponsiveHome({command,evaluate,waitFor,capture});
    await capture('homepage-desktop');
    await clickHomepageShader({evaluate,controls},1); await pause(1200); await capture('terrain');
    await clickText('Edit this shader');
    await waitFor('location.pathname==="/ide/index.html" && new URLSearchParams(location.search).get("mode")==="shader"');
    const editedScene=await evaluate('new URLSearchParams(location.search).get("scene")');
    await waitFor(`window.siteProbe.visible.includes(${JSON.stringify(editedScene+'.dl')})`);
    await capture('homepage-edit-shader');
    await clickText('DynLex Studio');
    await waitFor('location.pathname==="/index.html" && window.colorProbe.some(item=>item.text==="Challenges" && item.y<140)');
    await clickNavigation('Challenges');
    await waitFor('location.pathname === "/challenges/index.html" && document.title === "DynLex Challenges"');
    await revealText('Open the river challenge →');
    await capture('challenges');
    await clickNavigation('DynLex');
    await clickText('Try this in Studio');
    await waitFor('location.pathname==="/ide/index.html"');
    await studioToolbar({controls,evaluate,command,waitFor},'Run');
    await waitFor('window.siteProbe.texts.includes("64")');
    await capture('homepage-readability');
    await verifyHomepageStory({command,evaluate,waitFor,controls,capture});
  } else if(process.env.DYNLEX_SITE_SCENARIO==='context-recovery') {
    await waitFor('window.siteProbe.heroFrames>0');
    await verifyContextLoss({evaluate,waitFor,capture,graphicsMode});
    const presentations=await evaluate('window.siteProbe.presentations');
    await clickNavigation('Docs');
    await waitFor('location.pathname==="/wiki/index.html" && document.title==="DynLex Wiki"');
    await waitFor(`window.siteProbe.presentations>${presentations}`);
  } else {
  await verifyHomeShader({command,evaluate,waitFor});
  await verifyResponsiveHome({command,evaluate,waitFor,capture});
  await clickHomepageShader({evaluate,controls},1); await pause(1500); await capture('terrain');
  await clickHomepageShader({evaluate,controls},1); await pause(1500); await capture('nano');
  await clickNavigation('Challenges');
  await waitFor('location.pathname === "/challenges/index.html"');
  await pause(700);
  await controls.wheel(250);
  await capture('challenges');
  await waitFor('window.siteProbe.riverTitle !== null');
  const title = await evaluate('window.siteProbe.riverTitle');
  assert(title.descent > 0 && title.bottom >= title.descent, `The river title clipped descenders: ${JSON.stringify(title)}`);
  await clickNavigation('Docs');
  await waitFor('location.pathname === "/wiki/index.html" && document.title === "DynLex Wiki"');
  await pause(1600); await capture('docs');
  // Font and image delivery can finish after navigation under load. A continuous
  // paint loop must still fail to produce a full quiet interval.
  let previousPaint=await evaluate('window.siteProbe.paints'),quietSince=Date.now();
  const deadline=quietSince+10000;
  do {
    await pause(200);
    const paints=await evaluate('window.siteProbe.paints');
    if (paints!==previousPaint) {
      quietSince=Date.now();
      previousPaint=paints;
    }
    assert(Date.now()<deadline,'An unchanged documentation page kept repainting');
  } while (Date.now()-quietSince<800);
  console.log('Worker checks:', await evaluate(`import('/__tests__/workers.mjs').then(module => module.verifyWorkers(new URL(${JSON.stringify(assetBase)},location.href)))`));
  await clickNavigation('Studio');
  await waitFor('location.pathname === "/ide/index.html" && document.title === "DynLex Studio"');
  await studioMenu(controls,'View','Problems');
  await waitFor('window.siteProbe.texts.includes("No problems found.")');
  await studioMenu(controls,'View','Files');
  await pause(500); await capture('ide');
  await studioMenu(controls,'Run','Run program');
  await waitFor('window.siteProbe.texts.includes("Hello from DynLex.")');
  await click(120,480);
  await verifySourceCompletion({command,evaluate,waitFor,key,capture,
    source:'import lib/std.dl\npri',prefix:'',name:'ide'});
  await verifySourcePaste({command,evaluate,waitFor,key,source:'import lib/std.dl\nprint line 7'});
  await verifySourceSearch({command,waitFor,key,capture,revealText,source:'import lib/std.dl\nprint line 7',query:'7',replacement:'8',name:'ide'});
  await verifySourceNavigationAppearance({waitFor,disabled:true});
  await verifySourceDefinition({command,evaluate,waitFor,key,capture,source:'import lib/std.dl\nprint line 7',line:1,column:0,filename:'string.dl',name:'ide'});
  await verifySourceHover({command,evaluate,waitFor,key,capture,source:'import lib/std.dl\nprint line 7',name:'ide'});
  await verifySourceInspection({command,evaluate,waitFor,key,capture,source:'import lib/std.dl\nprint line 7',name:'ide'});
  await verifySourceFixes({command,evaluate,waitFor,key,capture,source:'import lib/std.dl\nprint line 7',name:'ide'});
  await verifySourceCallColors({command,evaluate,waitFor,key,capture,source:'import lib/std.dl\nprint line 7',name:'ide'});
  await key('Enter','Enter',13,2);
  await waitFor('window.siteProbe.texts.includes("7")');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText', { text:'import lib/std.dl\nprint line ""' });
  await key('End','End',35,2); await key('ArrowLeft','ArrowLeft',37);
  await command('Input.imeSetComposition', { text:'とうきょう', selectionStart:5, selectionEnd:5 });
  await waitFor('window.siteProbe.visible.some(text => text.includes("とうきょう"))');
  await command('Input.insertText', { text:'東京' });
  await evaluate('window.siteProbe.programOutput = ""');
  await studioMenu(controls,'Run','Run program');
  await waitFor('window.siteProbe.programOutput.includes("東京\\n")');
  await capture('ide-executed');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText',{text:'unrecognized instruction'});
  await studioMenu(controls,'View','Problems');
  await waitFor('window.siteProbe.visible.map(text=>text.trim()).join(" ").includes("This pattern couldn")');
  const beforeValid = await evaluate('window.siteProbe.diagnostics.length');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText',{text:'import lib/std.dl\nprint line "😀"'});
  await waitFor(`window.siteProbe.diagnostics.slice(${beforeValid}).some(result => result.diagnostics.length === 0)`);
  await waitFor(`window.colorProbe.some(item => item.text.includes('😀') && Math.abs(item.ink[0] - Math.pow((230/255+0.055)/1.055,2.4)) < 0.0001)`);
  await verifySourceCallColor({waitFor,text:'print line'});
  await capture('ide-analysis');
  await pause(1000);
  const analyzed = await evaluate('window.siteProbe.paints');
  await pause(500);
  assert.equal(await evaluate('window.siteProbe.paints'), analyzed, 'An idle analyzed editor kept repainting');
  await verifyIdeTheme({command,evaluate,waitFor,key,capture,
    controls:canvasControls({command,evaluate,capture}),source:'import lib/std.dl\nprint line "😀"'});
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText',{text:'import lib/std.dl\nloop while true:\n    ignore 1'});
  await studioMenu(controls,'Run','Run program'); await pause(1800); await studioMenu(controls,'Run','Stop program');
  await waitFor('window.siteProbe.texts.includes("Stopped.")');
  await clickText('Shader');
  await waitFor('window.siteProbe.texts.some(text => text.startsWith("Shader compiled in"))');
  await capture('shader-default');
  await clickText('Program');
  await studioMenu(controls,'Help','Language reference');
  await waitFor('location.pathname === "/wiki/index.html"');
  await evaluate('history.back()'); await waitFor('location.pathname === "/ide/index.html"');
  await evaluate('history.back()'); await waitFor('location.pathname === "/wiki/index.html"');
  await evaluate('history.back()'); await waitFor('location.pathname === "/challenges/index.html"');
  await evaluate('history.back()'); await waitFor('location.pathname === "/"'); await pause(500);
  await clickNavigation('Language');
  await waitFor('location.hash === "#language"'); await pause(1000);
  await capture('vocabulary');
  await clickText('Remix'); await clickText('Try these phrases in Studio');
  await waitFor('location.pathname==="/ide/index.html"');
  await key('Enter','Enter',13,2);
  await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:1100,y:700,deltaX:0,deltaY:300});
  await waitFor('window.siteProbe.texts.includes("The sketch is alive.")');
  await command('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/index.html#language`});
  await waitFor('window.siteProbe?.paints>2');
  await clickNavigation('Language'); await pause(1000); await clickText('Define'); await clickVisibleText('import lib/std.dl');
  await key('KeyA','a',65,2);
  await command('Input.insertText',{text:'import lib/std.dl\nprint line "Retained definition"'});
  await clickText('Remix'); await clickText('Define'); await clickText('Try these phrases in Studio'); await waitFor('location.pathname==="/ide/index.html"'); await studioMenu(controls,'Run','Run program');
  await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:1100,y:700,deltaX:0,deltaY:300});
  await waitFor('window.siteProbe.texts.includes("Retained definition")');
  await capture('vocabulary-executed');
  await clickNavigation('DynLex'); await waitFor('location.pathname === "/index.html"'); await pause(700);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:650});
  await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:600,y:650,deltaX:0,deltaY:720});
  await pause(900); await capture('scrolled');
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await pause(900); await verifyMobileSwipe({command,evaluate,waitFor}); await capture('mobile');
  await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await pause(500); await clickNavigation('Download');
  await waitFor('location.pathname === "/download.html" && window.siteProbe.texts.includes("DynLex for Linux")');
  for (let index = 0; index < 100 && downloads.length === 0; index++) await pause(50);
  assert.deepEqual(downloads, ['https://downloads.invalid/dynlex-linux-x64.deb']);
  await capture('download');
  const linkedSource = 'import lib/std.dl\nprint line "Shared link ran."\n';
  const entryUrl = '/ide/index.html?' + new URLSearchParams({
    code64: Buffer.from(linkedSource).toString('base64url'), name: 'linked.dl', autorun: 'true'
  });
  await command('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${entryUrl}` });
  await waitFor('window.siteProbe?.texts.includes("Shared link ran.")');
  await waitFor('window.siteProbe.diagnostics.some(result => result.uri.endsWith("/linked.dl") && result.diagnostics.length === 0)');
  const renamedUrl = '/ide/index.html?' + new URLSearchParams({
    code: 'import lib/std.dl\nprint line "Renamed source ran."\n', name: 'renamed.dl', autorun: '1'
  });
  await evaluate(`history.pushState(null, '', ${JSON.stringify(renamedUrl)}); dispatchEvent(new PopStateEvent('popstate'))`);
  await waitFor('window.siteProbe.texts.includes("Renamed source ran.")');
  await waitFor('window.siteProbe.diagnostics.some(result => result.uri.endsWith("/renamed.dl") && result.diagnostics.length === 0)');
  await studioMenu(controls,'File','Save source');
  await waitFor('window.siteProbe.downloads.some(item => item.name === "renamed.dl" && item.href.startsWith("blob:"))');
  await capture('ide-linked');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText',{text:'abcd'});
  await key('Home','Home',36,2);
  await key('ArrowRight','ArrowRight',39); await key('ArrowRight','ArrowRight',39);
  const replacementUrl = '/ide/index.html?' + new URLSearchParams({
    code: '#😀\nimport lib/std.dl\nprint line "Replacement source"\n', name: 'caret.dl'
  });
  await evaluate(`history.pushState(null, '', ${JSON.stringify(replacementUrl)}); dispatchEvent(new PopStateEvent('popstate'))`);
  await waitFor('window.siteProbe.diagnostics.some(result => result.uri.endsWith("/caret.dl") && result.diagnostics.length === 0)');
  await capture('ide-replaced');
  const compilations = await evaluate('window.siteProbe.compilations.length');
  await studioMenu(controls,'Help','Language reference'); await waitFor('location.pathname === "/wiki/index.html"');
  await evaluate('history.back()'); await waitFor('location.pathname === "/ide/index.html"');
  await pause(700);
  assert.equal(await evaluate('window.siteProbe.compilations.length'), compilations,
    'History navigation repeated the source link autorun');
  const shaderSource = 'import lib/shader.dl\nset the fragment color with a red channel of 0.2, a green channel of 0.4, a blue channel of 0.8 and an alpha channel of 1.0\n';
  const shaderUrl = '/ide/?' + new URLSearchParams({ mode: 'shader', name: 'preview.dl', code: shaderSource });
  await command('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${shaderUrl}` });
  await waitFor('window.siteProbe?.texts.some(text => text.startsWith("Shader compiled in"))');
  await waitFor('window.siteProbe.diagnostics.some(result => result.uri.endsWith("/preview.dl") && result.diagnostics.length === 0)');
  await capture('shader-inline');
  await pause(1200);
  const staticPaints = await evaluate('window.siteProbe.paints');
  await pause(500);
  assert.equal(await evaluate('window.siteProbe.paints'), staticPaints,
    'A shader without a time input kept repainting');
  await clickText('Program');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText', { text: 'import lib/std.dl\nprint line "Retained program tab"' });
  await clickText('Shader');
  await studioMenu(controls,'File','Save source');
  await waitFor('window.siteProbe.downloads.some(item => item.name === "preview.dl" && item.content !== undefined)');
  assert.equal(await evaluate('window.siteProbe.downloads.at(-1).content'), shaderSource,
    'Switching editor tabs replaced the shader source');
  const previewImage = async () => {
    await waitFor('window.siteProbe.previewBounds!==null');
    const bounds=await evaluate('window.siteProbe.previewBounds');
    return (await command('Page.captureScreenshot',{format:'png',clip:{...bounds,scale:1}})).data;
  };
  const successfulPreview = await previewImage();
  await evaluate('window.siteProbe.texts.length = 0');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText', { text: 'unknown shader instruction' });
  await studioToolbar({controls,evaluate,command,waitFor},'Run');
  await waitFor('window.siteProbe.texts.includes("Compilation failed.")');
  await capture('shader-failed-edit');
  assert.equal(await previewImage(), successfulPreview, 'A failed shader edit replaced the last successful preview');
  await evaluate('window.siteProbe.texts.length = 0');
  await click(120,480); await key('KeyA','a',65,2);
  await command('Input.insertText', { text: shaderSource });
  await studioToolbar({controls,evaluate,command,waitFor},'Run');
  await waitFor('window.siteProbe.texts.some(text => text.startsWith("Shader compiled in"))');
  await studioToolbar({controls,evaluate,command,waitFor},'Pause');
  await studioToolbar({controls,evaluate,command,waitFor},'Run');
  for (const scene of ['chromatophore', 'canyon-rim', 'paper-burn']) {
    const url = '/ide/index.html?' + new URLSearchParams({ mode: 'shader', scene });
    await evaluate(`window.siteProbe.texts.length = 0; history.pushState(null, '', ${JSON.stringify(url)}); dispatchEvent(new PopStateEvent('popstate'))`);
    await waitFor(`window.siteProbe.texts.includes(${JSON.stringify(scene + '.dl')}) && window.siteProbe.texts.some(text => text.startsWith("Shader compiled in"))`);
    await waitFor(`window.siteProbe.diagnostics.some(result => result.uri.endsWith(${JSON.stringify('/' + scene + '.dl')}) && result.diagnostics.length === 0)`);
    assert.deepEqual(await evaluate('window.siteProbe.builds.at(-1).stages'),
      scene === 'canyon-rim' ? ['fragment', 'vertex'] : ['fragment']);
    await pause(500); await capture('shader-' + scene);
  }
  await verifyHomepageStory({command,evaluate,waitFor,controls,capture});
  assert.equal(errors.length,0,JSON.stringify(errors));
  }
  await verifyContextLoss({evaluate,waitFor,capture,graphicsMode});
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('Site background preview passed.');
} finally {
  socket?.close();
  if (chrome.exitCode === null) {
    const stopped = new Promise(resolve => chrome.once('exit', resolve));
    process.kill(-chrome.pid, 'SIGTERM');
    await stopped;
  }
  await new Promise(resolve => server.close(resolve));
  await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
