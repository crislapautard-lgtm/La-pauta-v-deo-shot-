import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { generateSpanishVoiceTracks } from './voice-track.js';
import { createCharacterSvg, createSceneSvg, rasterizeSvg } from './puppet-art.js';

const execFileAsync = promisify(execFile);
const cleanText = (value) => String(value || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
const norm = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

function escapeFilterPath(value) {
  return String(value).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function dialogueCard(take, characters) {
  const byId = new Map(characters.map((person) => [person.id, person]));
  return take.dialogues.map((line) => {
    const name = byId.get(line.characterId)?.name || 'Personaje';
    return name.toUpperCase() + ': ' + cleanText(line.text);
  }).join('\n');
}

function buildCompositeFilter({ cast, width, height, spriteWidth, audioIndex, textPath }) {
  const filters = ['[0:v]format=yuv420p[base]'];
  let previous = 'base';
  cast.forEach((person, index) => {
    const input = index + 1;
    const x = Math.round(width * (0.5 + (index - (cast.length - 1) / 2) * 0.37) - spriteWidth / 2);
    const next = 'actor' + index;
    filters.push('[' + previous + '][' + input + ':v]overlay=x=\'' + x + '+sin(t*0.65+' + index + ')*6\':y=\'H-h-24+sin(t*2+' + index + ')*7\':shortest=1:format=auto[' + next + ']');
    previous = next;
  });
  const fontSize = width < height ? 27 : 31;
  filters.push('[' + previous + ']drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile=' + escapeFilterPath(textPath)
    + ':fontcolor=white:fontsize=' + fontSize + ':line_spacing=12:box=1:boxcolor=0x171321D9:boxborderw=18:x=(w-text_w)/2:y=h*0.78,format=yuv420p[vout]');
  return filters.join(';');
}

export function createLocal2DVideoPipeline({
  publicBaseUrl = process.env.PUBLIC_BASE_URL,
  outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output'),
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  generateVoiceTracks = generateSpanishVoiceTracks,
  renderSvg = rasterizeSvg,
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
} = {}) {
  return {
    name: 'local-2d-vector-puppet-espeak',
    async process(payload, { jobId, reportProgress }) {
      if (!publicBaseUrl || !/^https:\/\//i.test(publicBaseUrl)) {
        throw new Error('Configura PUBLIC_BASE_URL con la dirección HTTPS pública del servidor.');
      }
      const workDir = await mkdtemp(join(tmpdir(), 'pauta-local-2d-'));
      const clips = [];
      try {
        reportProgress({ phase: 'Creando voces españolas locales', progress: 3 });
        const tracks = await generateVoiceTracks(payload.takes, payload.characters, { workDir });
        if (!Array.isArray(tracks) || tracks.length !== payload.takes.length) {
          throw new Error('El motor de voz no devolvió una pista para cada toma.');
        }
        const width = payload.format === '9:16' ? 720 : 1280;
        const height = payload.format === '9:16' ? 1280 : 720;
        const spriteWidth = payload.format === '9:16' ? 270 : 230;
        const spriteHeight = payload.format === '9:16' ? 524 : 446;
        for (let index = 0; index < payload.takes.length; index += 1) {
          const take = payload.takes[index];
          const track = tracks[index];
          if (!track?.dataUrl?.startsWith('data:audio/wav;base64,')) {
            throw new Error('No se generó el audio de la toma ' + take.number + '.');
          }
          const audioPath = join(workDir, 'voice-' + (index + 1) + '.wav');
          const textPath = join(workDir, 'dialogue-' + (index + 1) + '.txt');
          const clipPath = join(workDir, 'take-' + (index + 1) + '.mp4');
          const backgroundSvg = join(workDir, 'scene-' + (index + 1) + '.svg');
          const backgroundPng = join(workDir, 'scene-' + (index + 1) + '.png');
          await writeFile(audioPath, Buffer.from(track.dataUrl.slice(track.dataUrl.indexOf(',') + 1), 'base64'));
          await writeFile(textPath, dialogueCard(take, payload.characters), 'utf8');
          await writeFile(backgroundSvg, createSceneSvg(take.director?.scene || 'huerto-atardecer', width, height), 'utf8');
          await renderSvg(backgroundSvg, backgroundPng, width, height);
          const cast = [...new Set(take.dialogues.map((line) => line.characterId))]
            .map((id) => payload.characters.find((person) => person.id === id))
            .filter(Boolean).slice(0, 4);
          const actorInputs = [];
          for (let actorIndex = 0; actorIndex < cast.length; actorIndex += 1) {
            const person = cast[actorIndex];
            const performance = (take.director?.performances || []).find((item) => norm(item.speaker) === norm(person.name)) || {};
            const svgPath = join(workDir, 'actor-' + (index + 1) + '-' + actorIndex + '.svg');
            const pngPath = join(workDir, 'actor-' + (index + 1) + '-' + actorIndex + '.png');
            await writeFile(svgPath, createCharacterSvg(person, performance), 'utf8');
            await renderSvg(svgPath, pngPath, spriteWidth, spriteHeight);
            actorInputs.push(pngPath);
          }
          const duration = Math.max(2, (track.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8);
          const composite = buildCompositeFilter({ cast, width, height, spriteWidth, audioIndex: actorInputs.length + 1, textPath });
          const args = ['-y', '-loop', '1', '-framerate', '24', '-i', backgroundPng];
          for (const actorPath of actorInputs) args.push('-loop', '1', '-framerate', '24', '-i', actorPath);
          args.push('-i', audioPath, '-filter_complex', composite, '-map', '[vout]', '-map', (actorInputs.length + 1) + ':a:0',
            '-t', String(duration), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25',
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest', clipPath);
          reportProgress({ phase: 'Director inteligente: escenario, personajes y actuación de la toma ' + take.number, progress: 8 + Math.round(index / payload.takes.length * 75) });
          await runFfmpeg(args);
          clips.push(clipPath);
        }
        reportProgress({ phase: 'Uniendo las tomas en un solo MP4', progress: 88 });
        const listPath = join(workDir, 'takes.txt');
        await writeFile(listPath, clips.map((file) => "file '" + file.replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
        await mkdir(outputDir, { recursive: true });
        const outputPath = join(outputDir, jobId + '.mp4');
        await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath]);
        const durationSeconds = tracks.reduce((sum, item) => sum + (item.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8, 0);
        reportProgress({ phase: 'MP4 terminado con voces y personajes 2D animados', progress: 99 });
        return { url: publicBaseUrl.replace(/\/+$/, '') + '/api/jobs/' + jobId + '/video', filePath: outputPath, mimeType: 'video/mp4', durationSeconds };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}
