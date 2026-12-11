import { planCharacterPerformance } from './animation/character-brain.js';

const n=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const scenes=[['noche-romantica',['noche','luna','cita','amor','beso']],['drama-lluvia',['lluvia','lloro','lagrimas','triste','adios']],['confrontacion',['mentira','traicion','furioso','basta']],['celebracion',['fiesta','feliz','cumpleanos']],['misterio',['secreto','misterio','oscuro','descubri']]];
const has=(t,ws)=>ws.some(w=>t.includes(n(w)));

export function buildDirectorPlan(shots=[]){
  const last=new Map();
  return {
    engine:'director-local-v2',
    shots:shots.map((lines,i)=>{
      const cast=[...new Set(lines.map(x=>x.voice).filter(Boolean))];
      const all=n(lines.map(x=>x.text).join(' '));
      const scene=scenes.find(x=>has(all,x[1]))?.[0]||['huerto-atardecer','plaza-dia','jardin-tarde','calle-noche','casa-interior','parque-manana'][i%6];
      const performances=lines.map((line,j)=>{
        const fallback=['serio','confiado','pensativo'][(i+j)%3];
        const planned=planCharacterPerformance(line,{shotIndex:i,lineIndex:j,previousEmotion:last.get(line.voice)||fallback});
        last.set(line.voice,planned.emotion);
        return {
          speaker:line.voice,
          emotion:planned.emotion,
          action:planned.action,
          intensity:planned.intensity,
          camera:planned.camera,
          movement:planned.movement,
          variationSeed:planned.variationSeed,
        };
      });
      return {number:i+1,cast,scene,performances,summary:cast.length?'Escena '+scene.replace(/-/g,' ')+' · '+cast.join(' y '):'Toma sin diálogo'};
    })
  };
}

export function directorStatus(p){
  return {
    shots:p.shots.length,
    dialogueLines:p.shots.reduce((a,s)=>a+s.performances.length,0),
    actors:new Set(p.shots.flatMap(s=>s.cast)).size
  };
}
