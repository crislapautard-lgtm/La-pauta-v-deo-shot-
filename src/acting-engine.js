import * as vision from '@mediapipe/tasks-vision';

const TAU = Math.PI * 2;
const maskCache = new WeakMap();

export const ACTING = Object.freeze({
  surprise: /[¿¡]|\b(que|como|increible|sorpresa|no puede ser|en serio)\b/i,
  laugh: /\b(jaja|jeje|reir|riendo|carcajada)\b|😂|🤣/i,
  sad: /\b(triste|llorar|perdon|lo siento|extrano|pena|me duele)\b/i,
  angry: /\b(basta|vete|mentira|callate|jamas|enojado|enfadado|furioso)\b/i,
  walk: /\b(caminar|camina|caminando|corre|vamos|sigueme|ven conmigo)\b/i,
  greet: /\b(hola|buenos dias|buenas|bienvenido|adios|hasta luego|saluda)\b/i,
  point: /\b(mira|senala|ahi|alli|ese|esa|esto)\b/i,
  emphatic: /\b(escucha|ahora mismo|te lo digo|nunca|siempre)\b|!{2,}/i,
});
const smooth = (v) => { const x=Math.max(0,Math.min(1,v)); return x*x*(3-2*x); };

export function actingFor(text = '') {
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const command = normalized.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
  const commands = [
    [/\b(caminar|camina|caminando|walk|andar|andate)\b/, 'walk'],
    [/\b(salir|sale|salte|alejarse|alejate|irse|vete|exit)\b/, 'exit'],
    [/\b(girarse|girar|voltearse|voltear|darse vuelta|date vuelta|turn|girar)\b/, 'turn'],
    [/\b(usar telefono|usa telefono|mirar telefono|mira telefono|mostrar telefono|telefono|celular|movil|phone)\b/, 'phone'],
    [/\b(saludar|saluda|saludo|despedirse|hola|buenas|greet|wave)\b/, 'greet'],
    [/\b(senalar|senala|apuntar|apunta|mira|ahi|alli|point)\b/, 'point'],
    [/\b(escuchar|escucha|esperar|espera|reaccionar|reacciona|listen)\b/, 'listen']
  ];
  for (const [pattern, action] of commands) if (pattern.test(command)) return action;
  for (const [name, pattern] of Object.entries(ACTING)) if (pattern.test(normalized)) return name;
  return 'talk';
}

export function makeEnvelope(buffer, samplesPerSecond = 60) {
  const channel=buffer.getChannelData(0), size=Math.max(1,Math.floor(buffer.sampleRate/samplesPerSecond));
  const result=new Float32Array(Math.ceil(channel.length/size)); let peak=0;
  for(let i=0;i<result.length;i++){let sum=0,n=0;for(let j=i*size;j<Math.min(channel.length,(i+1)*size);j+=3){sum+=channel[j]*channel[j];n++;}result[i]=Math.sqrt(sum/Math.max(1,n));peak=Math.max(peak,result[i]);}
  if(peak) for(let i=0;i<result.length;i++){const a=result[Math.max(0,i-1)],b=result[Math.min(result.length-1,i+1)];result[i]=Math.min(1,((a+2*result[i]+b)/4)/peak);}
  return result;
}
export function sampleEnvelope(env,seconds,rate=1){if(!env?.length||seconds<0)return 0;const p=seconds*rate*60,a=Math.min(env.length-1,Math.floor(p)),b=Math.min(env.length-1,a+1),f=p-a;return env[a]*(1-f)+env[b]*f;}

function mapPoint(p,image,box){if(!p)return null;const s=Math.min(box.width/image.width,box.height/image.height),w=image.width*s,h=image.height*s;return{x:box.x+(box.width-w)/2+p.x*w,y:box.y+(box.height-h)/2+p.y*h};}

function makeCutout(image,mask){
  if(!mask?.data||!mask.width||!mask.height)return image;
  if(maskCache.has(image))return maskCache.get(image);
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(image,0,0);
  const alpha=document.createElement('canvas');alpha.width=image.width;alpha.height=image.height;
  const ac=alpha.getContext('2d');const id=ac.createImageData(image.width,image.height);
  const mw=mask.width,mh=mask.height,data=mask.data;
  for(let y=0;y<image.height;y++){const my=Math.min(mh-1,Math.floor(y*mh/image.height));for(let x=0;x<image.width;x++){const mx=Math.min(mw-1,Math.floor(x*mw/image.width));const a=Math.max(0,Math.min(255,Math.round(data[my*mw+mx]*255)));const k=(y*image.width+x)*4;id.data[k]=255;id.data[k+1]=255;id.data[k+2]=255;id.data[k+3]=a;}}
  ac.putImageData(id,0,0);c.globalCompositeOperation='destination-in';c.drawImage(alpha,0,0);c.globalCompositeOperation='source-over';
  maskCache.set(image,canvas);return canvas;
}

function poseMotion(pose,index,time,emotion,speaking){
  const walk=emotion==='walk'||emotion==='exit';
  const phone=emotion==='phone';
  const turn=emotion==='turn';
  const phase=time*(walk?6.6:2.4);
  const wave=Math.sin(phase),wave2=Math.sin(phase+Math.PI);
  const offsets={
    11:{x:turn?-.035:0,y:Math.sin(phase*.7)*.008},
    12:{x:turn?.035:0,y:-Math.sin(phase*.7)*.008},
    13:{x:walk?-.025*wave:phone?.018: speaking?-.012*Math.max(0,wave):0,y:walk?.012*Math.cos(phase):phone?.015:0},
    14:{x:walk?.025*wave:phone?-.018:speaking?.012*Math.max(0,wave):0,y:walk?-.012*Math.cos(phase):phone?.015:0},
    15:{x:walk?-.075*wave:phone?.025: speaking?-.045*Math.max(0,wave):0,y:walk?.025*Math.cos(phase):phone?.035: speaking?-.025*Math.max(0,wave):0},
    16:{x:walk?.075*wave:phone?-.025: speaking?.045*Math.max(0,wave2):0,y:walk?-.025*Math.cos(phase):phone?.035: speaking?-.025*Math.max(0,wave2):0},
    23:{x:turn?-.018:0,y:walk?.012*Math.sin(phase):0},
    24:{x:turn?.018:0,y:walk?-.012*Math.sin(phase):0},
    25:{x:walk?-.055*wave:0,y:walk?-.045*Math.max(0,Math.cos(phase)):0},
    26:{x:walk?.055*wave:0,y:walk?-.045*Math.max(0,-Math.cos(phase)):0},
    27:{x:walk?-.10*wave:0,y:walk?-.075*Math.max(0,Math.cos(phase)):0},
    28:{x:walk?.10*wave:0,y:walk?-.075*Math.max(0,-Math.cos(phase)):0},
    29:{x:walk?-.10*wave:0,y:walk?-.075*Math.max(0,Math.cos(phase)):0},
    30:{x:walk?.10*wave:0,y:walk?-.075*Math.max(0,-Math.cos(phase)):0},
    31:{x:walk?-.10*wave:0,y:walk?-.075*Math.max(0,Math.cos(phase)):0},
    32:{x:walk?.10*wave:0,y:walk?-.075*Math.max(0,-Math.cos(phase)):0}
  };
  return offsets[index]||{x:0,y:0};
}
function faceDisplacement(pose,x,y,time,action,speaking=false,intensity=1){
  if(!pose?.length)return{x:0,y:0};
  const walking=action==='walk'||action==='exit';
  const phase=time*(walking?6.8:2.25),s=Math.sin(phase),c=Math.cos(phase);
  const pulse=Math.max(0,Math.sin(time*5.4));
  const greet=action==='greet',point=action==='point',phone=action==='phone';
  const sit=action==='sit',stand=action==='stand',angry=action==='angry',sad=action==='sad',laugh=action==='laugh';
  const motion={
    11:{x:walking?-s*.018:angry?-.012:0,y:walking?-.012*Math.abs(s):sad?.006:0,r:.12},
    12:{x:walking?s*.018:angry?.012:0,y:walking?-.012*Math.abs(s):sad?.006:0,r:.12},
    13:{x:walking?-s*.055:greet?.025:point?.045:phone?-.025:angry?-.035:speaking?-.022*pulse:0,y:walking?-.018:phone?.025:angry?-.012:0,r:.10},
    14:{x:walking?s*.055:greet?-.025:point?-.045:phone?.025:angry?.035:speaking?.022*pulse:0,y:walking?.018:phone?.025:angry?-.012:0,r:.10},
    15:{x:walking?-s*.115:greet?.045:point?.19:phone?-.045:angry?-.11:speaking?-.07*pulse:0,y:walking?-.045:greet?-.20:point?-.035:phone?.085:angry?.045:speaking?-.045*pulse:0,r:.085},
    16:{x:walking?s*.115:greet?-.045:point?-.19:phone?.045:angry?.11:speaking?.07*pulse:0,y:walking?.045:greet?-.20:point?-.035:phone?.085:angry?.045:speaking?-.045*pulse:0,r:.085},
    23:{x:walking?-s*.018:sit?-.025:stand?.012:0,y:walking?.018:sit?.065:stand?-.035:0,r:.14},
    24:{x:walking?s*.018:sit?.025:stand?-.012:0,y:walking?.018:sit?.065:stand?-.035:0,r:.14},
    25:{x:walking?-s*.095:sit?-.07:0,y:walking?-.09*Math.max(0,c):sit?.07:stand?-.04:0,r:.09},
    26:{x:walking?s*.095:sit?.07:0,y:walking?-.09*Math.max(0,-c):sit?.07:stand?-.04:0,r:.09},
    27:{x:walking?-s*.13:sit?-.10:0,y:walking?-.13*Math.max(0,c):sit?.11:stand?-.06:0,r:.08},
    28:{x:walking?s*.13:sit?.10:0,y:walking?-.13*Math.max(0,-c):sit?.11:stand?-.06:0,r:.08},
    29:{x:walking?-s*.13:sit?-.10:0,y:walking?-.13*Math.max(0,c):sit?.11:stand?-.06:0,r:.075},
    30:{x:walking?s*.13:sit?.10:0,y:walking?-.13*Math.max(0,-c):sit?.11:stand?-.06:0,r:.075}
  };
  let dx=0,dy=0;
  for(const key of Object.keys(motion)){
    const i=Number(key),joint=pose[i],m=motion[i];
    if(!joint||(joint.visibility??1)<.18)continue;
    const distance=Math.hypot(x-joint.x,y-joint.y);
    const w=Math.exp(-(distance*distance)/(2*m.r*m.r));
    dx+=m.x*w;dy+=m.y*w;
  }
  const torso=Math.exp(-((x-.5)**2+(y-.52)**2)/.045);
  if(walking){dx+=s*.025*torso;dy-=Math.abs(c)*.018*torso;}
  else if(sit){dy+=.035*torso;}
  else if(stand){dy-=.025*torso;}
  else{dx+=Math.sin(time*1.6)*.006*torso;dy+=Math.sin(time*2)*.005*torso;}
  if(action==='turn')dx+=s*.045*Math.exp(-((x-.5)**2+(y-.48)**2)/.022);
  if(angry){dx+=Math.sin(time*11)*.009*torso;dy-=.008*torso;}
  if(sad)dy+=.012*torso;
  if(laugh)dy+=Math.abs(Math.sin(time*8))*.018*torso;
  return{x:Math.max(-.23,Math.min(.23,dx*intensity)),y:Math.max(-.23,Math.min(.23,dy*intensity))};
}
function affine(s0,s1,s2,d0,d1,d2){
  const den=s0.x*(s1.y-s2.y)+s1.x*(s2.y-s0.y)+s2.x*(s0.y-s1.y);
  if(Math.abs(den)<.0001)return null;
  const a=(d0.x*(s1.y-s2.y)+d1.x*(s2.y-s0.y)+d2.x*(s0.y-s1.y))/den;
  const c=(d0.x*(s2.x-s1.x)+d1.x*(s0.x-s2.x)+d2.x*(s1.x-s0.x))/den;
  const e=(d0.x*(s1.x*s2.y-s2.x*s1.y)+d1.x*(s2.x*s0.y-s0.x*s2.y)+d2.x*(s0.x*s1.y-s1.x*s0.y))/den;
  const b=(d0.y*(s1.y-s2.y)+d1.y*(s2.y-s0.y)+d2.y*(s0.y-s1.y))/den;
  const d=(d0.y*(s2.x-s1.x)+d1.y*(s0.x-s2.x)+d2.y*(s1.x-s0.x))/den;
  const f=(d0.y*(s1.x*s2.y-s2.x*s1.y)+d1.y*(s2.x*s0.y-s0.x*s2.y)+d2.y*(s0.x*s1.y-s1.x*s0.y))/den;
  return[a,b,c,d,e,f];
}
function triangle(ctx,image,s0,s1,s2,d0,d1,d2){
  const m=affine(s0,s1,s2,d0,d1,d2);if(!m)return;
  ctx.save();ctx.beginPath();ctx.moveTo(d0.x,d0.y);ctx.lineTo(d1.x,d1.y);ctx.lineTo(d2.x,d2.y);ctx.closePath();ctx.clip();
  ctx.transform(...m);ctx.drawImage(image,0,0);ctx.restore();
}
function drawWarp(ctx,image,pose,box,time,emotion,speaking,intensity=1){
  if(!pose?.length||pose.length<29)return false;
  const cols=12,rows=16,vertices=[];
  for(let y=0;y<=rows;y++){vertices[y]=[];for(let x=0;x<=cols;x++){const u=x/cols,v=y/rows,move=faceDisplacement(pose,u,v,time,emotion,speaking,intensity);vertices[y][x]={s:{x:u*image.width,y:v*image.height},d:{x:box.x+u*box.width+move.x*box.width,y:box.y+v*box.height+move.y*box.height}};}}
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const a=vertices[y][x],b=vertices[y][x+1],c=vertices[y+1][x],d=vertices[y+1][x+1];
    triangle(ctx,image,a.s,b.s,c.s,a.d,b.d,c.d);triangle(ctx,image,b.s,d.s,c.s,b.d,d.d,c.d);
  }
  return true;
}

function drawMouth(ctx,face,image,box,speech,emotion,speaking){
  if(!face?.length)return;
  const p=(i)=>mapPoint(face[i],image,box),l=p(61),r=p(291),u=p(13),d=p(14);if(!l||!r||!u||!d)return;
  const cx=(l.x+r.x)/2,cy=(u.y+d.y)/2,rx=Math.max(2,Math.hypot(r.x-l.x,r.y-l.y)*.48);
  let open=speaking?.025+Math.pow(Math.max(0,speech),.72)*.38:.008;
  if(emotion==='surprise')open=Math.max(open,.27);if(emotion==='angry'||emotion==='emphatic')open=Math.max(open,.12);
  const ry=Math.max(1.2,rx*Math.min(.45,open+.025));
  ctx.save();ctx.translate(cx,cy);ctx.rotate(Math.atan2(r.y-l.y,r.x-l.x));ctx.fillStyle='#321018';ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,TAU);ctx.fill();
  if(ry>rx*.09){ctx.fillStyle='#d65370';ctx.beginPath();ctx.ellipse(0,ry*.42,rx*.65,ry*.3,0,0,TAU);ctx.fill();ctx.fillStyle='#fff2ed';ctx.beginPath();ctx.ellipse(0,-ry*.65,rx*.55,Math.max(.8,ry*.15),0,0,TAU);ctx.fill();}
  ctx.restore();
}
function drawExpression(ctx,face,image,box,time,emotion){
  if(!face?.length)return;const p=(i)=>mapPoint(face[i],image,box);
  const blink=(time%4.3)>4.08?Math.sin(((time%4.3)-4.08)/.22*Math.PI):0;
  if(blink>.04)for(const [a,b]of[[159,145],[386,374]]){const x=p(a),y=p(b);if(x&&y){ctx.strokeStyle='#382126';ctx.lineWidth=Math.max(1,image.width*.002);ctx.beginPath();ctx.moveTo(x.x,x.y);ctx.quadraticCurveTo((x.x+y.x)/2,(x.y+y.y)/2+image.height*.012*blink,y.x,y.y);ctx.stroke();}}
  if(['surprise','sad','angry','emphatic'].includes(emotion)){for(const [a,b]of[[70,105],[300,334]]){const x=p(a),y=p(b);if(x&&y){ctx.strokeStyle='rgba(45,24,27,.8)';ctx.lineWidth=Math.max(1.2,image.width*.003);ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x.x,x.y);ctx.quadraticCurveTo((x.x+y.x)/2,(x.y+y.y)/2+(emotion==='surprise'?-1:1)*image.height*.008,y.x,y.y);ctx.stroke();}}}
}

export function drawPortrait(ctx,image,face,box,options={}){
  const{time=0,actionTime=time,speech=0,emotion='listen',isSpeaking=false,pose=null,mask=null,intensity=1}=options;
  const walk=emotion==='walk'||emotion==='exit',phase=actionTime*(walk?6.8:2.1);
  const bob=walk?Math.abs(Math.sin(phase))*box.height*.009:Math.sin(phase)*box.height*.003;
  const sway=walk?Math.sin(phase*.5)*box.width*.012:Math.sin(phase)*box.width*.004;
  const exit=emotion==='exit'?Math.min(1,Math.max(0,actionTime/1.8)):0;
  const moving={...box,x:box.x+sway-box.width*1.15*exit,y:box.y+bob};
  const cutout=makeCutout(image,mask);
  ctx.save();
  const warped=drawWarp(ctx,cutout,pose,moving,actionTime,emotion,isSpeaking,intensity);
  if(!warped)ctx.drawImage(cutout,moving.x,moving.y,moving.width,moving.height);
  ctx.restore();
  drawMouth(ctx,face,image,moving,speech,emotion,isSpeaking);
  drawExpression(ctx,face,image,moving,time,emotion);
}

export function detectFaceAndPose(vision,image){
  const face=vision.face.detect(image).faceLandmarks?.[0]||null;
  const pose=vision.pose.detect(image).landmarks?.[0]||null;
  let mask=null;
  try{const result=vision.segmenter.segment(image);const item=result.confidenceMasks?.[0];if(item)mask={data:item.getAsFloat32Array(),width:item.width,height:item.height};}
  catch(error){console.warn('No se pudo separar el fondo del personaje:',error);}
  return{face,pose,mask,bodyRigReady:!!pose};
}

export async function loadVision(){
  const assetBase = `${import.meta.env.BASE_URL}models/`;
  const wasmBase = `${import.meta.env.BASE_URL}mediapipe/wasm`;
  const files=await vision.FilesetResolver.forVisionTasks(wasmBase);
  const [face,pose,segmenter]=await Promise.all([
    vision.FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:`${assetBase}face_landmarker.task`},runningMode:'IMAGE',numFaces:1}),
    vision.PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:`${assetBase}pose_landmarker_lite.task`},runningMode:'IMAGE',numPoses:1}),
    vision.ImageSegmenter.createFromOptions(files,{baseOptions:{modelAssetPath:`${assetBase}selfie_segmenter.tflite`},runningMode:'IMAGE',outputCategoryMask:false,outputConfidenceMasks:true})
  ]);
  return{face,pose,segmenter};
}
export function transitionValue(from,to,elapsed,duration=.28){return from+(to-from)*smooth(elapsed/duration);}
export function actingForTurn(text,isSpeaking){if(!isSpeaking){const r=actingFor(text);return r==='walk'||r==='point'||r==='greet'?'listen':r;}return actingFor(text);}
