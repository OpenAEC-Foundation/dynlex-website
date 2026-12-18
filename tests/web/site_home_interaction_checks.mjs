import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';

export async function verifyResponsiveHome({command,evaluate,waitFor,capture}) {
  const arrows=()=>evaluate('window.iconProbe.filter(item=>item.x<60 || item.x>innerWidth-60)');
  const captions = () => evaluate(`Object.fromEntries(window.colorProbe.map(
    ({text, x, y, width, height}) => [text, {x,y,width,height}]))`);
  const resize = async (width, height, deviceScaleFactor, mobile) => {
    await evaluate('void (window.beforeResponsivePaint = window.colorProbe)');
    await command('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor,mobile});
    await waitFor(`innerWidth === ${width} && innerHeight === ${height} &&
      document.querySelector('canvas').width === ${width * deviceScaleFactor} &&
      window.colorProbe !== window.beforeResponsivePaint && window.colorProbe.length > 0`);
  };
  const desktop = await captions();
  assert(desktop['Discord ↗'], 'The main navigation should link to Discord.');
  assert(desktop['Human words.'], 'The desktop headline should fit its first line.');
  const editLabel = 'Edit this shader';
  assert(desktop[editLabel], 'The homepage should name the shader edit action.');
  try {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      await resize(width, height, 2, true);
      const phone = await captions();
      const discord = phone['Discord ↗'];
      assert(discord?.y < 140 && discord.width >= desktop['Discord ↗'].width - 2,
        `The Discord link should fit in the mobile header at ${width}px.`);
      assert(phone['Human words.'] && phone['Machine speed.'], `The headline should fit two lines at ${width}px.`);
      assert(phone['Human words.'].height < desktop['Human words.'].height * 0.55,
        'A narrow viewport should scale the headline separately from desktop.');
      const edge=await arrows();
      assert(edge.some(item=>item.x<50) && edge.some(item=>item.x>width-50),'Shader arrows must stay at the screen edges.');
      const edit = phone[editLabel];
      assert(edit?.y < 550 && edit.x + edit.width / 2 < width,
        `The full shader edit label should fit at ${width}px.`);
      assert(phone.Docs.y < 110, 'The mobile navigation should use a compact header.');
      await capture('homepage-phone-'+width);
      if (width === 390) {
        await resize(width, height, 3, true);
        const denser = await captions();
        for (const label of ['DynLex', 'Human words.', editLabel])
          assert(Math.abs(phone[label].y - denser[label].y) < 2, `Pixel density moved ${label}.`);
      }
    }
    await resize(624, 900, 2, true);
    const widePhone = await captions();
    assert(Math.abs(widePhone.Speed.y - widePhone['Discord ↗'].y) < 4,
      'A wider compact viewport should fit the navigation in one row.');
    for (const [width, height] of [[812, 375], [932, 430]]) {
      await resize(width, height, 2, true);
      const landscape = await captions();
      assert(landscape['Human words.'] && landscape[editLabel]?.y < height - 5,
        `The landscape headline and actions should fit at ${width}×${height}.`);
      await capture('homepage-landscape-'+width);
    }
  } finally {
    await resize(1280, 900, 1, false);
  }
  console.log('The homepage adapts to phone, landscape and desktop widths at independent display densities.');
}

export async function verifyHomeShader({command,evaluate,waitFor}) {
  await waitFor('window.siteProbe.heroFrames > 2');
  const frames = () => evaluate('window.siteProbe.heroFrames');
  const beforeBlur = await frames();
  await evaluate('window.dispatchEvent(new Event("blur"))');
  await waitFor('!document.hidden && window.siteProbe.heroFrames > ' + (beforeBlur + 2));

  const {targetInfo:{targetId:home}} = await command('Target.getTargetInfo');
  const {targetId:other} = await command('Target.createTarget', {url:'about:blank'});
  try {
    await command('Target.activateTarget', {targetId:other});
    await waitFor('document.hidden');
    await pause(250);
    const hiddenFrames = await frames();
    await pause(400);
    assert.equal(await frames(), hiddenFrames, 'The shader kept rendering in a hidden tab.');
    await command('Target.activateTarget', {targetId:home});
    await waitFor('!document.hidden && window.siteProbe.heroFrames > ' + (hiddenFrames + 2));
  } finally {
    await command('Target.closeTarget', {targetId:other});
  }
  console.log('The home shader continues without focus and resumes after a hidden tab.');
}

export async function verifyMobileSwipe({command,evaluate,waitFor}) {
  const positions = 'JSON.stringify(window.colorProbe.map(item => [item.text, Math.round(item.y)]))';
  const before = await evaluate(positions);
  const url = await evaluate('location.href');
  await command('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:5});
  const touch = (type, y) => command('Input.dispatchTouchEvent', {
    type, touchPoints: y === undefined ? [] : [{x:195,y,id:1}],
  });
  try {
    await touch('touchStart', 725);
    for (const y of [695, 640, 570, 495, 420, 345, 265]) await touch('touchMove', y);
    await touch('touchEnd');
    await waitFor(positions + ' !== ' + JSON.stringify(before));
    assert.equal(await evaluate('location.href'), url, 'A swipe activated a link.');
  } finally {
    await command('Emulation.setTouchEmulationEnabled', {enabled:false});
  }
  console.log('Mobile Chrome touch scrolling updates the document without activating a link.');
}

export async function clickHomepageShader({evaluate,controls},direction) {
  const point=await evaluate(`window.iconProbe.find(item=>item.x${direction<0?'<60':'>innerWidth-60'} && item.y>140)`);
  assert(point,'The shader navigation arrow is missing');
  await controls.click(point.x,point.y);
}
