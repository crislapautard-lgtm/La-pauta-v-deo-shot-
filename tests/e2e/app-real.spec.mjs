import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { drawFrutiBackdrop } from '../../src/fruti-backdrop.js';

const root = path.resolve('test-results/e2e');
const framesDir = path.join(root, 'frames');
const videoDir = path.join(root, 'video');
const reportPath = path.join(root, 'e2e-report.json');

function wavDataUri(seconds) {
  const rate = 22050;
  const samples = Math.max(1, Math.floor(rate * seconds));
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    const envelope = Math.min(1, i / 220, (samples - i) / 330);
    const mod = 0.65 + 0.35 * Math.sin(2 * Math.PI * 3 * i / rate);
    wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 6500 * envelope * mod), 44 + i * 2);
  }
  return 'data:audio/wav;base64,' + wav.toString('base64');
}

async function routeSyntheticPuter(page) {
  await page.route(/^https:\/\/js\.puter\.com\/v2\/?$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `(() => {
        const makeWav = (text) => {
          const rate = 22050;
          const seconds = Math.max(0.25, text.length * 0.06);
          const count = Math.floor(rate * seconds);
          const bytes = new Uint8Array(44 + count * 2);
          const view = new DataView(bytes.buffer);
          const ascii = (offset, value) => { for (let i=0;i<value.length;i++) bytes[offset+i]=value.charCodeAt(i); };
          ascii(0,'RIFF'); view.setUint32(4,36+count*2,true); ascii(8,'WAVE'); ascii(12,'fmt ');
          view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
          view.setUint32(24,rate,true); view.setUint32(28,rate*2,true); view.setUint16(32,2,true);
          view.setUint16(34,16,true); ascii(36,'data'); view.setUint32(40,count*2,true);
          for(let i=0;i<count;i++){
            const fade=Math.min(1,i/220,(count-i)/330);
            const mod=.65+.35*Math.sin(2*Math.PI*3*i/rate);
            view.setInt16(44+i*2,Math.round(Math.sin(2*Math.PI*440*i/rate)*6500*fade*mod),true);
          }
          let binary=''; for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
          return 'data:audio/wav;base64,'+btoa(binary);
        };
        window.puter = {
          ai: { txt2speech: async (text, voice) => ({ src: makeWav(String(text)) }) },
          net: { fetch: async (src) => fetch(src) }
        };
      })();`
    });
  });
}

async function pngPhoto(page, color, label) {
  const base64 = await page.evaluate(({ color, label }) => {
    const c = document.createElement('canvas'); c.width=320; c.height=420;
    const x=c.getContext('2d'); x.fillStyle='#fff5e9'; x.fillRect(0,0,320,420);
    x.fillStyle=color; x.beginPath(); x.arc(160,130,78,0,Math.PI*2); x.fill();
    x.fillStyle=color; x.fillRect(90,220,140,160);
    x.fillStyle='#222'; x.font='bold 22px sans-serif'; x.textAlign='center'; x.fillText(label,160,405);
    return c.toDataURL('image/png').split(',')[1];
  }, { color, label });
  return Buffer.from(base64, 'base64');
}

async function pngBackdrop(page, label) {
  const base64 = await page.evaluate((label) => {
    const c = document.createElement('canvas'); c.width=640; c.height=960;
    const x=c.getContext('2d');
    const sky=x.createLinearGradient(0,0,0,620); sky.addColorStop(0,'#38a9e8'); sky.addColorStop(1,'#b8e8ff');
    x.fillStyle=sky; x.fillRect(0,0,640,960);
    x.fillStyle='#6b9b43'; x.fillRect(0,620,640,340);
    x.fillStyle='#477c35'; x.fillRect(0,760,640,200);
    for(let i=0;i<9;i++){ const px=55+(i*71)%540, py=670+(i*43)%240; x.fillStyle=['#ef563c','#f6c84c','#dc4d83'][i%3]; x.beginPath(); x.arc(px,py,18+(i%3)*4,0,Math.PI*2); x.fill(); }
    x.fillStyle='rgba(20,30,20,.7)'; x.font='bold 28px sans-serif'; x.fillText(label,24,54);
    return c.toDataURL('image/png').split(',')[1];
  },label);
  return Buffer.from(base64,'base64');
}

async function uploadTwoBackgrounds(page) {
  for (let i=1;i<=2;i++) {
    await page.getByLabel(`Escenario de toma ${i}`).setInputFiles({
      name:`escenario-${i}.png`,mimeType:'image/png',buffer:await pngBackdrop(page,`ESCENA ${i}`)
    });
  }
}

async function setCharacterNames(page, first='RUBEN', second='LUISA') {
  await page.getByLabel('Nombre del personaje 1').fill(first);
  await page.getByLabel('Nombre del personaje 2').fill(second);
}

async function uploadTwoPhotos(page, invalidFirst = false) {
  const inputs=page.locator('input[type="file"][aria-label^="Imagen PNG del personaje"]');
  await inputs.nth(0).setInputFiles({
    name: invalidFirst ? 'foto-invalida.png' : 'ruben.png',
    mimeType: 'image/png',
    buffer: invalidFirst ? Buffer.from('esto no es una imagen') : await pngPhoto(page,'#f07822','RUBEN')
  });
  await inputs.nth(1).setInputFiles({ name:'luisa.png', mimeType:'image/png', buffer:await pngPhoto(page,'#ed5b9b','LUISA') });
  if (!invalidFirst) {
    await expect(page.getByText(/Personaje cargado: ruben\.png/i)).toBeVisible();
    await expect(page.getByText(/Personaje cargado: luisa\.png/i)).toBeVisible();
  }
}

async function imageStats(page, framePath, shotIndex) {
  const b64=(await readFile(framePath)).toString('base64');
  const backdropSource=drawFrutiBackdrop.toString();
  return page.evaluate(async ({b64,backdropSource})=>{
    const img=new Image(); img.src='data:image/png;base64,'+b64; await img.decode();
    const c=document.createElement('canvas'); c.width=img.width; c.height=img.height;
    const ctx=c.getContext('2d',{willReadFrequently:true}); ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data;
    const baseline=document.createElement('canvas'); baseline.width=c.width; baseline.height=c.height;
    const bctx=baseline.getContext('2d',{willReadFrequently:true});
    const draw=(new Function('return ('+backdropSource+')'))();
    const shotIndex=Number(/toma2/.test(location.hash)?1:0);
    draw(bctx,c.width,c.height,shotIndex,null);
    const bg=bctx.getImageData(0,0,c.width,c.height).data;
    let dark=0,topBlue=0,topN=0,grass=0,lowerN=0,fruit=0,centerDiff=0,centerN=0,subtitleDark=0,subtitleLight=0,yellow=0;
    const step=2;
    for(let y=0;y<c.height;y+=step) for(let x=0;x<c.width;x+=step){
      const i=(y*c.width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
      if(y<c.height*.68&&r+g+b<150)dark++;
      if(y<c.height*.1){topN++;if(b>r&&b>120)topBlue++;}
      if(y>c.height*.5){lowerN++;if(g>r*1.08&&g>b*1.03)grass++;}
      if((r>145&&r>g*1.35&&r>b*1.2)||(r>160&&g>75&&g<190&&b<100)||(r>170&&g>135&&b<90))fruit++;
      if(x>c.width*.08&&x<c.width*.92&&y>c.height*.18&&y<c.height*.72){centerN++;if(Math.max(Math.abs(r-bg[i]),Math.abs(g-bg[i+1]),Math.abs(b-bg[i+2]))>38)centerDiff++;}
      if(y>c.height*.68){if(r<65&&g<65&&b<75)subtitleDark++;if(r>185&&g>185&&b>185)subtitleLight++;if(r>220&&g>175&&g<235&&b<120)yellow++;}
    }
    return {width:c.width,height:c.height,darkRatio:dark/((c.width/step)*(c.height*.68/step)),skyBlueRatio:topBlue/topN,grassRatio:grass/lowerN,fruitPixels:fruit,centralDifferenceRatio:centerDiff/centerN,subtitleDarkPixels:subtitleDark,subtitleLightPixels:subtitleLight,karaokeYellowPixels:yellow};
  },{b64,backdropSource});
}

async function comparePngs(page, firstPath, secondPath) {
  const first=(await readFile(firstPath)).toString('base64');
  const second=(await readFile(secondPath)).toString('base64');
  return page.evaluate(async ({first,second})=>{
    const decode=async(value)=>{
      const image=new Image(); image.src='data:image/png;base64,'+value; await image.decode();
      const canvas=document.createElement('canvas'); canvas.width=image.width; canvas.height=image.height;
      const ctx=canvas.getContext('2d'); ctx.drawImage(image,0,0);
      return {width:canvas.width,height:canvas.height,data:ctx.getImageData(0,0,canvas.width,canvas.height).data};
    };
    const [a,b]=await Promise.all([decode(first),decode(second)]);
    let whole=0,wholeN=0,center=0,centerN=0;
    for(let y=0;y<a.height;y+=3) for(let x=0;x<a.width;x+=3){
      const i=(y*a.width+x)*4;
      const changed=Math.max(Math.abs(a.data[i]-b.data[i]),Math.abs(a.data[i+1]-b.data[i+1]),Math.abs(a.data[i+2]-b.data[i+2]))>32;
      wholeN++; if(changed)whole++;
      if(x>a.width*.08&&x<a.width*.92&&y>a.height*.18&&y<a.height*.75){centerN++;if(changed)center++;}
    }
    return {wholeDifference:whole/wholeN,centralDifference:center/centerN};
  },{first,second});
}

function probeVideo(file) {
  return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{encoding:'utf8'}));
}

function probeLastPtsTime(file, selector) {
  const result = JSON.parse(execFileSync('ffprobe', [
    '-v','error','-select_streams',selector,'-show_packets',
    '-show_entries','packet=pts_time','-of','json',file
  ], { encoding: 'utf8' }));
  const pts = (result.packets || []).map(packet => Number(packet.pts_time)).filter(Number.isFinite);
  return pts.length ? Math.max(...pts) : NaN;
}

function probePacketDuration(file, selector, fallbackRate = 0) {
  const result = JSON.parse(execFileSync('ffprobe',[
    '-v','error','-select_streams',selector,'-show_packets',
    '-show_entries','packet=pts_time,duration_time','-of','json',file
  ],{encoding:'utf8'}));
  const packets = result.packets || [];
  const points = packets.map(packet => Number(packet.pts_time)).filter(Number.isFinite);
  if (!points.length) return NaN;
  const maxPoint = Math.max(...points);
  const ends = packets.map(packet => {
    const pts = Number(packet.pts_time);
    const duration = Number(packet.duration_time);
    return Number.isFinite(pts) && Number.isFinite(duration) ? pts + duration : NaN;
  }).filter(Number.isFinite);
  const maxEnd = ends.length ? Math.max(...ends) : NaN;
  return Number.isFinite(maxEnd) && maxEnd > maxPoint
    ? maxEnd
    : maxPoint + (fallbackRate > 0 ? 1 / fallbackRate : 0);
}

test('Fase 1c: genera, descarga y analiza el vídeo de la aplicación real',async({page})=>{
  test.setTimeout(240000);
  await mkdir(framesDir,{recursive:true}); await mkdir(videoDir,{recursive:true});
  const pageErrors=[]; const consoleErrors=[];
  page.on('pageerror',e=>pageErrors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  await routeSyntheticPuter(page);
  await page.goto('./');
  await expect(page.getByRole('heading',{name:'La Pauta VideoShot'})).toBeVisible();
  await setCharacterNames(page);
  await uploadTwoPhotos(page);
  await uploadTwoBackgrounds(page);
  const scriptLines=[
    'TOMA 1','RUBEN: ¡Luisa! [ACCIÓN: sorpresa]','LUISA: Vine a buscarte porque tenemos que hablar de lo que pasó ayer. [ACCIÓN: hablar]',
    'TOMA 2','LUISA: ¡Rubén! [ACCIÓN: señalar]','RUBEN: Te estuve buscando por todo el huerto y tenemos que hablar ahora mismo. [ACCIÓN: caminar]'
  ];
  await page.getByLabel('Diálogos de toma 1').fill('RUBEN: ¡Luisa! [ACCIÓN: sorpresa]\nLUISA: Vine a buscarte porque tenemos que hablar de lo que pasó ayer. [ACCIÓN: hablar]');
  await page.getByLabel('Diálogos de toma 2').fill('LUISA: ¡Rubén! [ACCIÓN: señalar]\nRUBEN: Te estuve buscando por todo el huerto y tenemos que hablar ahora mismo. [ACCIÓN: caminar]');
  const dialogues=['¡Luisa!','Vine a buscarte porque tenemos que hablar de lo que pasó ayer.','¡Rubén!','Te estuve buscando por todo el huerto y tenemos que hablar ahora mismo.'];
  const shotDurations=[0,1].map(i=>Math.max(30,.25+dialogues.slice(i*2,i*2+2).reduce((sum,t)=>sum+Math.max(.25,t.length*.06)+.32,0)+.25));
  const expectedDuration=shotDurations.reduce((a,b)=>a+b,0);
  await page.getByRole('button',{name:'Generar video'}).click();
  await expect(page.locator('video')).toBeVisible({timeout:180000});
  const captureDebug=await page.evaluate(()=>window.__PAUTA_CAPTURE_DEBUG__ || null);
  console.log('PAUTA_CAPTURE_DEBUG='+JSON.stringify(captureDebug));
  // La cantidad de renders es una medición, no un criterio de duración:
  // una tasa baja en CI no debe ocultar el análisis real del archivo exportado.
  expect(captureDebug?.renderCalls,'debe existir al menos un render').toBeGreaterThan(0);
  expect(captureDebug?.renderSamplesMs?.length,'debe registrar duración por render').toBe(captureDebug.renderCalls);
  expect(Number.isFinite(captureDebug?.maxRenderMs),'debe medir el render más lento').toBe(true);
  expect(Number.isFinite(captureDebug?.maxMainThreadBlockMs),'debe medir bloqueos largos del hilo').toBe(true);
  expect(captureDebug?.canvasRect?.top,'canvas visible dentro del viewport').toBeGreaterThanOrEqual(0);
  expect(captureDebug?.canvasRect?.bottom,'canvas visible dentro del viewport').toBeLessThanOrEqual(1000);
  await expect(page.locator('a[download]')).toBeVisible();
  const downloadPromise=page.waitForEvent('download');
  await page.locator('a[download]').click();
  const download=await downloadPromise;
  const file=path.join(videoDir,download.suggestedFilename());
  await download.saveAs(file);
  const probe=probeVideo(file);
  const countedProbe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_type,codec_name,width,height,duration,avg_frame_rate,r_frame_rate,nb_read_frames','-show_entries','format=duration,format_name','-of','json',file],{encoding:'utf8'}));
  const videoStream=probe.streams.find(s=>s.codec_type==='video');
  const audioStream=probe.streams.find(s=>s.codec_type==='audio');
  const countedVideo=countedProbe.streams.find(s=>s.codec_type==='video');
  const countedAudio=countedProbe.streams.find(s=>s.codec_type==='audio');
  expect(videoStream,'debe existir pista de vídeo').toBeTruthy();
  expect(audioStream,'debe existir pista de audio').toBeTruthy();
  expect(videoStream.width).toBeGreaterThan(0); expect(videoStream.height).toBeGreaterThan(0);
  let duration=Number(probe.format.duration);
  if(!Number.isFinite(duration)||duration<=0){
    const remux=file.replace(/\.(webm|mp4)$/i,'-remux.$1');
    execFileSync('ffmpeg',['-y','-i',file,'-c','copy',remux],{stdio:'ignore'});
    const remuxProbe=probeVideo(remux); duration=Number(remuxProbe.format.duration);
  }
  const fpsParts=String(countedVideo.avg_frame_rate && countedVideo.avg_frame_rate !== '0/0' ? countedVideo.avg_frame_rate : countedVideo.r_frame_rate || '0/1').split('/').map(Number);
  const fps=fpsParts[1] ? fpsParts[0]/fpsParts[1] : 0;
  const videoFrames=Number(countedVideo.nb_read_frames);
  const videoLastPtsTime = probeLastPtsTime(file,'v:0');
  const audioLastPtsTime = probeLastPtsTime(file,'a:0');
  const videoDuration=probePacketDuration(file,'v:0',fps);
  const audioDuration=probePacketDuration(file,'a:0') || Number(countedAudio?.duration || audioStream.duration || duration);
  console.log('PAUTA_FFPROBE_PTS='+JSON.stringify({videoLastPtsTime,audioLastPtsTime,videoDuration,audioDuration,headerDuration:duration}));
  expect(duration,'duración real frente al guion/audio sintético').toBeGreaterThan(0);
  expect(Number.isFinite(videoDuration),'ffprobe debe contar fotogramas de vídeo').toBe(true);
  expect(videoLastPtsTime,'el último PTS de vídeo debe acercarse al final del guion').toBeGreaterThan(expectedDuration-1.2);
  expect(videoDuration,'la pista de vídeo debe cubrir prácticamente toda la escena (margen máximo de 1 s por cierre del último frame)').toBeGreaterThan(expectedDuration-1.0);
  expect(Math.abs(videoDuration-audioDuration),'vídeo y audio deben terminar sincronizados').toBeLessThanOrEqual(.6);
  expect(Math.abs(duration-expectedDuration),`duración ${duration.toFixed(3)}s vs esperada ${expectedDuration.toFixed(3)}s`).toBeLessThanOrEqual(1.0);
  const ext=path.extname(file).slice(1).toLowerCase();
  const container=String(probe.format.format_name||'').toLowerCase();
  expect(ext==='webm'?container.includes('webm'):container.includes('mp4')||container.includes('mov')).toBeTruthy();
  if (ext === 'mp4') {
    expect(videoStream.codec_name, 'MP4 debe usar H.264').toBe('h264');
    expect(audioStream.codec_name, 'MP4 debe usar AAC').toBe('aac');
  } else {
    expect(['vp9','vp8']).toContain(videoStream.codec_name);
    expect(audioStream.codec_name).toBe('opus');
  }

  const frameRows=[];
  for(let shot=0;shot<2;shot++){
    for(const pct of [0.2,0.35,0.5,0.65,0.85]){
      const time=shotDurations.slice(0,shot).reduce((a,b)=>a+b,0)+shotDurations[shot]*pct;
      const name=`toma${shot+1}_${Math.round(pct*100)}.png`;
      const frame=path.join(framesDir,name);
      execFileSync('ffmpeg',['-y','-ss',String(time),'-i',file,'-frames:v','1','-vf','scale=540:960',frame],{stdio:'ignore'});
      const metrics=await imageStats(page,frame,shot);
      expect(metrics.darkRatio,`${name}: píxeles oscuros <3%`).toBeLessThan(.03);
      expect(metrics.skyBlueRatio,`${name}: cielo azul en 10% superior`).toBeGreaterThan(.5);
      expect(metrics.grassRatio,`${name}: vegetación oliva/verde en mitad inferior`).toBeGreaterThan(.04);
      expect(metrics.fruitPixels,`${name}: colores saturados del huerto`).toBeGreaterThan(50);
      expect(metrics.centralDifferenceRatio,`${name}: personaje distinto del fondo`).toBeGreaterThan(.08);
      if(shot===1 && pct>=0.8){
        expect(metrics.subtitleDarkPixels,`${name}: recuadro oscuro de subtítulos`).toBeGreaterThan(100);
        expect(metrics.subtitleLightPixels,`${name}: texto claro`).toBeGreaterThan(5);
        expect(metrics.karaokeYellowPixels,`${name}: palabra activa amarilla`).toBeGreaterThan(2);
      }
      frameRows.push({shot:shot+1,percent:pct,time,file:name,...metrics});
    }
  }
  const difference=execFileSync('ffmpeg',['-i',file,'-vf',`select='eq(n,30)',scale=96:96,tile=1x1`,'-frames:v','1','-f','md5','-'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  expect(difference).toBeTruthy();
  const shotOneMotion=await comparePngs(page,path.join(framesDir,'toma1_20.png'),path.join(framesDir,'toma1_85.png'));
  const shotTwoMotion=await comparePngs(page,path.join(framesDir,'toma2_35.png'),path.join(framesDir,'toma2_65.png'));
  const betweenShots=await comparePngs(page,path.join(framesDir,'toma1_50.png'),path.join(framesDir,'toma2_50.png'));
  expect(shotOneMotion.centralDifference,'gestos visibles durante la toma de diálogo').toBeGreaterThan(.01);
  expect(shotTwoMotion.centralDifference,'movimiento visible dentro de toma 2').toBeGreaterThan(.01);
  expect(betweenShots.wholeDifference,'cambio de fondo/composición entre tomas').toBeGreaterThan(.12);
  expect(pageErrors,'errores JS inesperados').toEqual([]);
  expect(consoleErrors,'errores de consola inesperados').toEqual([]);
  const report={
    phase:'2D-articulated',branch:'feature/2d-articulated-puppets',
    app:'Vite production build served by vite preview',
    syntheticDoubles:['solo stub de https://js.puter.com/v2/ que devuelve .src con WAV mono PCM 16-bit 22050 Hz; fotos PNG generadas localmente en test'],
    realPuterVoiceTested:false,realPuterVoiceNote:'La voz real de Puter NO se probó.',
    imagesRemainLocal:true,characters:['RUBEN','LUISA'],scriptShots:2,
    extension:ext,exportMode:captureDebug?.exportMode,container:probe.format.format_name,videoCodec:videoStream.codec_name,audioCodec:audioStream.codec_name,
    dimensions:[videoStream.width,videoStream.height],durationSeconds:duration,expectedDurationSeconds:expectedDuration,
    durationDifferenceSeconds:Math.abs(duration-expectedDuration),
    videoLastPtsTime,audioLastPtsTime,videoDuration,audioDuration,
    shotOneMotion,shotTwoMotion,betweenShots,frames:frameRows,
    pageErrors,consoleErrors,captureDebug
  };
  await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
  console.log('FASE_1C_REPORT='+JSON.stringify(report));
});


test('Diagnóstico: resolución móvil reducida y un solo personaje',async({page})=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:360,height:640});
  await page.addInitScript(()=>{
    try {
      Object.defineProperty(navigator,'userAgent',{configurable:true,get:()=> 'Mozilla/5.0 (Linux; Android 12; Mobile) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'});
      Object.defineProperty(navigator,'deviceMemory',{configurable:true,get:()=>2});
      Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,get:()=>4});
      Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,get:()=>5});
    } catch {}
  });
  await routeSyntheticPuter(page);
  await page.goto('./');
  await expect(page.getByText(/Android ligero/)).toBeVisible();
  await page.getByLabel('Nombre del personaje 1').fill('RUBEN');
  await page.getByRole('button',{name:'Quitar personaje'}).nth(1).click();
  const singleCharacterPhoto=page.locator('input[type="file"][aria-label^="Imagen PNG del personaje"]').first();
  await expect(singleCharacterPhoto).toHaveCount(1);
  await singleCharacterPhoto.setInputFiles({
    name:'ruben-mobile.png',mimeType:'image/png',buffer:await pngPhoto(page,'#f07822','RUBEN')
  });
  await expect(page.getByText(/Personaje cargado: ruben-mobile\.png/i)).toBeVisible();
  await uploadTwoBackgrounds(page);
  await page.getByLabel('Diálogos de toma 1').fill('RUBEN: Hola, esta es la prueba de un personaje.');
  await page.getByLabel('Diálogos de toma 2').fill('RUBEN: Ahora comprobamos el segundo escenario.');
  await page.getByRole('button',{name:'Generar video'}).click();
  await expect(page.locator('video')).toBeVisible({timeout:120000});
  const debug=await page.evaluate(()=>window.__PAUTA_CAPTURE_DEBUG__||null);
  expect(debug?.finished).toBe(true);
  expect(debug?.renderSamplesMs?.length).toBe(debug?.renderCalls);
  const downloadPromise=page.waitForEvent('download');
  await page.locator('a[download]').click();
  const download=await downloadPromise;
  const file=path.join(videoDir,'diagnostico-mobile-1-personaje-'+download.suggestedFilename());
  await download.saveAs(file);
  const probe=probeVideo(file);
  const videoStream=probe.streams.find(s=>s.codec_type==='video');
  const audioStream=probe.streams.find(s=>s.codec_type==='audio');
  const fpsParts=String(videoStream.avg_frame_rate||'0/1').split('/').map(Number);
  const fps=fpsParts[1]?fpsParts[0]/fpsParts[1]:0;
  const videoLastPtsTime=probeLastPtsTime(file,'v:0');
  const audioLastPtsTime=probeLastPtsTime(file,'a:0');
  const videoDuration=probePacketDuration(file,'v:0',fps);
  const audioDuration=probePacketDuration(file,'a:0');
  const extension=path.extname(file).slice(1).toLowerCase();
  const report={profile:'Android ligero',viewport:[360,640],expectedCanvas:[480,854],extension,exportMode:debug.exportMode,videoCodec:videoStream.codec_name,audioCodec:audioStream.codec_name,videoSize:[videoStream.width,videoStream.height],duration:Number(probe.format.duration),videoDuration,audioDuration,videoLastPtsTime,audioLastPtsTime,renderCalls:debug.renderCalls,maxRenderMs:debug.maxRenderMs,maxMainThreadBlockMs:debug.maxMainThreadBlockMs,longTaskCount:debug.longTaskCount,renderSamplesMs:debug.renderSamplesMs};
  await writeFile(path.join(root,'mobile-single-character-report.json'),JSON.stringify(report,null,2)+'\n');
  console.log('PAUTA_MOBILE_SINGLE_CHARACTER='+JSON.stringify(report));
  expect(videoStream).toBeTruthy();
  expect(audioStream).toBeTruthy();
  expect(videoStream.width).toBe(480);
  expect(videoStream.height).toBe(854);
  expect(['mp4','webm']).toContain(extension);
  if (extension === 'mp4') { expect(videoStream.codec_name).toBe('h264'); expect(audioStream.codec_name).toBe('aac'); }
  expect(videoDuration,'el vídeo reducido debe cubrir las dos tomas').toBeGreaterThan(4.4);
});

test('Fase 1c: guion vacío muestra error claro y no se bloquea',async({page})=>{
  await page.goto('/');
  await page.getByLabel('Diálogos de toma 1').fill('');
  await page.getByLabel('Diálogos de toma 2').fill('');
  const button=page.getByRole('button',{name:'Generar video'}); await button.click();
  await expect(page.getByText('Completa la TOMA 1 con al menos un diálogo de personaje.')).toBeVisible();
  await expect(button).toBeEnabled(); await expect(button).toHaveText('Generar video');
});

test('Fase 1c: personaje sin foto muestra error claro y no se bloquea',async({page})=>{
  await page.goto('/');
  await setCharacterNames(page);
  await page.getByLabel('Diálogos de toma 1').fill('RUBEN: Hola.');
  await page.getByLabel('Diálogos de toma 2').fill('LUISA: Adiós.');
  const button=page.getByRole('button',{name:'Generar video'}); await button.click();
  await expect(page.getByText(/Falta la fotografía de RUBEN/)).toBeVisible();
  await expect(button).toBeEnabled();
});

test('Fase 1c: foto PNG corrupta muestra error claro y no se bloquea',async({page})=>{
  await page.goto('/'); await setCharacterNames(page);
  const input=page.locator('input[type="file"][aria-label^="Imagen PNG del personaje"]').nth(0);
  await input.setInputFiles({name:'foto-invalida.png',mimeType:'image/png',buffer:Buffer.from('esto no es una imagen')});
  await expect(page.getByText('No se pudo abrir foto-invalida.png.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Generar video'})).toBeEnabled();
});
