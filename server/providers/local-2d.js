import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { generateSpanishVoiceTracks } from './voice-track.js';

const execFileAsync = promisify(execFile);
const sleepSafeText = (value) => String(value || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
const FRUIT_COLORS = ['0xE95B45', '0xF4A62A', '0xD94B86', '0x70B85A', '0x8B67C8', '0xE6C84A'];

function escapeFilterPath(value) {
  return String(value).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function dialogueCard(take, characters) {
  const byId = new Map(characters.map((person) => [person.id, person]));
  return take.dialogues.map((line) => {
    const name = byId.get(line.characterId)?.name || 'Personaje';
    return name.toUpperCase() + ': ' + sleepSafeText(line.text);
  }).join('\n');
}

export function createLocal2DVideoPipeline({
  publicBaseUrl = process.env.PUBLIC_BASE_URL,
  outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output'),
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  generateVoiceTracks = generateSpanishVoiceTracks,
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
} = {}) {
  return {
    name: 'local-2d-animatic-espeak',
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
        for (let index = 0; index < payload.takes.length; index += 1) {
          const take = payload.takes[index];
          const track = tracks[index];
          if (!track?.dataUrl?.startsWith('data:audio/wav;base64,')) {
            throw new Error('No se generó el audio de la toma ' + take.number + '.');
          }
          const audioPath = join(workDir, 'voice-' + (index + 1) + '.wav');
          const textPath = join(workDir, 'dialogue-' + (index + 1) + '.txt');
          const clipPath = join(workDir, 'take-' + (index + 1) + '.mp4');
          await writeFile(audioPath, Buffer.from(track.dataUrl.slice(track.dataUrl.indexOf(',') + 1), 'base64'));
          await writeFile(textPath, dialogueCard(take, payload.characters), 'utf8');
          const duration = Math.max(2, (track.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8);
          const cast = [...new Set(take.dialogues.map((line) => line.characterId))]
            .map((id) => payload.characters.find((person) => person.id === id)).filter(Boolean).slice(0, 4);
          const filters = [
            'drawbox=x=0:y=0:w=iw:h=ih:color=0x231A36:t=fill',
            'drawbox=x=0:y=ih*0.64:w=iw:h=ih*0.36:color=0x52314B:t=fill',
            ...cast.map((person, personIndex) => {
              const x = Math.round(width * (0.18 + personIndex * (0.64 / Math.max(1, cast.length))));
              const color = FRUIT_COLORS[(index + personIndex) % FRUIT_COLORS.length];
              return 'drawbox=x=' + (x - 48) + ':y=' + Math.round(height * 0.28) + ':w=96:h=96:color=' + color + ':t=fill,drawbox=x=' + (x - 36) + ':y=' + Math.round(height * 0.28 + 96) + ':w=72:h=170:color=0xF2D7B8:t=fill';
            }),
            'drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile=' + escapeFilterPath(textPath) + ':fontcolor=white:fontsize=' + (payload.format === '9:16' ? 30 : 34) + ':line_spacing=12:box=1:boxcolor=0x171321CC:boxborderw=22:x=(w-text_w)/2:y=h*0.72',
            'zoompan=z=\'min(zoom+0.00035,1.045)\':d=1:s=' + width + 'x' + height + ':fps=24',
            'format=yuv420p',
          ].join(',');
          reportProgress({ phase: 'Animando personajes y escena de la toma ' + take.number, progress: 8 + Math.round(index / payload.takes.length * 75) });
          await runFfmpeg([
            '-y', '-f', 'lavfi', '-i', 'color=c=0x231A36:s=' + width + 'x' + height + ':r=24:d=' + duration,
            '-i', audioPath, '-vf', filters, '-map', '0:v:0', '-map', '1:a:0',
            '-t', String(duration), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '27',
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-shortest', clipPath,
          ]);
          clips.push(clipPath);
        }
        reportProgress({ phase: 'Uniendo las tomas en un solo MP4', progress: 88 });
        const listPath = join(workDir, 'takes.txt');
        await writeFile(listPath, clips.map((file) => "file '" + file.replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
        await mkdir(outputDir, { recursive: true });
        const outputPath = join(outputDir, jobId + '.mp4');
        await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '27', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', outputPath]);
        const durationSeconds = tracks.reduce((sum, track) => sum + (track.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8, 0);
        reportProgress({ phase: 'MP4 terminado con voces', progress: 99 });
        return { url: publicBaseUrl.replace(/\/+$/, '') + '/api/jobs/' + jobId + '/video', filePath: outputPath, mimeType: 'video/mp4', durationSeconds };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}
