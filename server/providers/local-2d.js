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

async function createKaraokeSubtitles(track, workDir, takeIndex) {
  const subtitles = [];
  const cues = Array.isArray(track.cues) ? track.cues : [];
  for (let cueIndex = 0; cueIndex < cues.length; cueIndex += 1) {
    const cue = cues[cueIndex];
    const speaker = String(cue.speaker || 'PERSONAJE').toUpperCase();
    const words = cleanText(cue.text).split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const lineText = speaker + ': ' + words.join(' ');
    const linePath = join(workDir, 'subtitle-' + (takeIndex + 1) + '-' + cueIndex + '.txt');
    await writeFile(linePath, lineText, 'utf8');
    const duration = Math.max(0.05, Number(cue.endSeconds) - Number(cue.startSeconds));
    const weights = words.map((word) => Math.max(1, word.replace(/[^\p{L}\p{N}]/gu, '').length));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let consumed = 0;
    const wordCues = [];
    let prefixLength = speaker.length + 2;
    for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
      const word = words[wordIndex];
      const startSeconds = Number(cue.startSeconds) + duration * consumed / totalWeight;
      consumed += weights[wordIndex];
      const endSeconds = Number(cue.startSeconds) + duration * consumed / totalWeight;
      const wordPath = join(workDir, 'subtitle-word-' + (takeIndex + 1) + '-' + cueIndex + '-' + wordIndex + '.txt');
      await writeFile(wordPath, word, 'utf8');
      wordCues.push({ path: wordPath, startSeconds, endSeconds, prefixLength });
      prefixLength += word.length + 1;
    }
    subtitles.push({ linePath, lineText, startSeconds: Number(cue.startSeconds) || 0, endSeconds: Number(cue.endSeconds) || 0, wordCues });
  }
  return subtitles;
}

function buildCompositeFilter({ actors, width, spriteWidth, textPath, track, subtitles }) {
  const filters = ["[0:v]zoompan=z='min(zoom+0.00062,1.055)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=" + width + 'x' + (width === 720 ? 1280 : 720) + ':fps=24,format=yuv420p[base]'];
  let previous = 'base';
  const position = (index) => Math.round(width * (0.5 + (index - (actors.length - 1) / 2) * 0.37) - spriteWidth / 2);
  const overlay = (input, index, next, enable = '') => {
    const x = position(index);
    const action = String(actors[index]?.performance?.action || 'talk').toLowerCase();
    const direction = index === 0 ? -1 : 1;
    const travel = ['walk', 'run'].includes(action) ? '+sin(t*2.8+' + index + ')*' + Math.round(width * 0.065)
      : action === 'walk-away' ? '+' + direction + '*min(t*22\\,' + Math.round(width * 0.17) + ')'
        : ['exit', 'farewell'].includes(action) ? '+' + direction + '*min(t*48\\,' + Math.round(width * 0.5) + ')'
          : ['hug', 'embrace', 'reassure'].includes(action) ? (index === 0 ? '+' : '-') + 'min(t*18\\,' + Math.round(width * 0.075) + ')'
            : action === 'recoil' ? (index === 0 ? '-' : '+') + 'min(t*24\\,' + Math.round(width * 0.06) + ')' : '';
    const bob = ['walk', 'run', 'walk-away', 'exit', 'farewell'].includes(action) ? 'sin(t*7+' + index + ')*13' : 'sin(t*2+' + index + ')*7';
    filters.push('[' + previous + '][' + input + ':v]overlay=x=\'' + x + travel + '+sin(t*0.65+' + index + ')*6\':y=\'H-h-24+' + bob + '\':shortest=1:format=auto'
      + (enable ? ':enable=\'' + enable + '\'' : '') + '[' + next + ']');
    previous = next;
  };
  actors.forEach((actor, index) => {
    overlay(actor.baseInput, index, 'actor' + index);
    const moving = ['walk', 'run', 'walk-away', 'exit', 'farewell'].includes(actor.performance.action);
    overlay(actor.alternateInput, index, 'actor' + index + 'move', moving ? 'lt(mod(t*2\\,1)\\,0.5)' : '0');
    overlay(actor.blinkInput, index, 'actor' + index + 'blink', 'gte(mod(t\\,3.4)\\,3.12)*lt(mod(t\\,3.4)\\,3.3)');
    const speaking = (track.cues || []).filter((cue) => norm(cue.speaker) === norm(actor.person.name));
    const speakingWindows = speaking.map((cue) => 'between(t\\,' + Math.max(0, Number(cue.startSeconds) || 0).toFixed(3) + '\\,' + Math.max(0.01, Number(cue.endSeconds) || 0.01).toFixed(3) + ')').join('+');
    const mouthEnable = speakingWindows ? '(' + speakingWindows + ')*lt(mod(t*5\\,1)\\,0.48)' : '0';
    overlay(actor.mouthInput, index, 'actor' + index + 'mouth', mouthEnable);
  });
  const fontSize = width < 720 ? 27 : 31;
  if (subtitles.length) {
    let subtitleIndex = 0;
    for (const cue of subtitles) {
      const lineLabel = 'subtitleLine' + subtitleIndex;
      filters.push('[' + previous + ']drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile=' + escapeFilterPath(cue.linePath)
        + ":fontcolor=white:fontsize=" + fontSize + ":line_spacing=10:box=1:boxcolor=0x171321D9:boxborderw=18:x=(w-text_w)/2:y=h*0.78"
        + ":enable='between(t\\," + cue.startSeconds.toFixed(3) + "\\," + cue.endSeconds.toFixed(3) + ")'[" + lineLabel + "]");
      previous = lineLabel;
      for (const word of cue.wordCues) {
        const xOffset = Math.round(word.prefixLength * fontSize * 0.55);
        const wordLabel = 'subtitleWord' + subtitleIndex++;
        filters.push('[' + previous + ']drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile=' + escapeFilterPath(word.path)
          + ":fontcolor=0xFFE45C:fontsize=" + fontSize + ":box=0:x='(w-text_w)/2+" + xOffset + "':y=h*0.78"
          + ":enable='between(t\\," + word.startSeconds.toFixed(3) + "\\," + word.endSeconds.toFixed(3) + ")'[" + wordLabel + "]");
        previous = wordLabel;
      }
    }
  } else {
    filters.push('[' + previous + ']drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile=' + escapeFilterPath(textPath)
      + ':fontcolor=white:fontsize=' + fontSize + ':line_spacing=12:box=1:boxcolor=0x171321D9:boxborderw=18:x=(w-text_w)/2:y=h*0.78[subtitlesFallback]');
    previous = 'subtitlesFallback';
  }
  filters.push('[' + previous + ']format=yuv420p[vout]');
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
          const uploadedBackground = take.background ? join(workDir, 'uploaded-scene-' + (index + 1) + (take.background.mimeType === 'image/jpeg' ? '.jpg' : '.png')) : null;
          await writeFile(audioPath, Buffer.from(track.dataUrl.slice(track.dataUrl.indexOf(',') + 1), 'base64'));
          await writeFile(textPath, dialogueCard(take, payload.characters), 'utf8');
          if (take.background) {
            await writeFile(uploadedBackground, Buffer.from(take.background.dataUrl.slice(take.background.dataUrl.indexOf(',') + 1), 'base64'));
            await runFfmpeg(['-y', '-i', uploadedBackground, '-vf', 'scale=' + width + ':' + height + ':force_original_aspect_ratio=increase,crop=' + width + ':' + height + ',setsar=1', '-frames:v', '1', backgroundPng]);
          } else {
            await writeFile(backgroundSvg, createSceneSvg(take.director?.scene || 'huerto-atardecer', width, height), 'utf8');
            await renderSvg(backgroundSvg, backgroundPng, width, height);
          }
          const cast = [...new Set(take.dialogues.map((line) => line.characterId))]
            .map((id) => payload.characters.find((person) => person.id === id))
            .filter(Boolean).slice(0, 4);
          const actors = [];
          const actorInputs = [];
          for (let actorIndex = 0; actorIndex < cast.length; actorIndex += 1) {
            const person = cast[actorIndex];
            const performance = (take.director?.performances || []).find((item) => norm(item.speaker) === norm(person.name)) || {};
            const variants = [
              { key: 'base', options: {} },
              { key: 'blink', options: { blink: true } },
              { key: 'mouth', options: { mouthOpen: true, alternatePose: ['walk', 'run', 'walk-away', 'exit', 'farewell'].includes(performance.action) } },
              { key: 'alternate', options: { alternatePose: true } },
            ];
            const actor = { person, performance };
            for (const variant of variants) {
              const svgPath = join(workDir, 'actor-' + (index + 1) + '-' + actorIndex + '-' + variant.key + '.svg');
              const pngPath = join(workDir, 'actor-' + (index + 1) + '-' + actorIndex + '-' + variant.key + '.png');
              await writeFile(svgPath, createCharacterSvg(person, performance, { ...variant.options, referenceImageDataUrl: person.image?.dataUrl || '' }), 'utf8');
              await renderSvg(svgPath, pngPath, spriteWidth, spriteHeight);
              actor[variant.key + 'Input'] = actorInputs.length + 1;
              actorInputs.push(pngPath);
            }
            actors.push(actor);
          }
          const duration = Math.max(2, (track.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8);
          const subtitles = await createKaraokeSubtitles(track, workDir, index);
          const composite = buildCompositeFilter({ actors, width, spriteWidth, textPath, track, subtitles });
          const audioIndex = actorInputs.length + 1;
          const args = ['-y', '-loop', '1', '-framerate', '24', '-i', backgroundPng];
          for (const actorPath of actorInputs) args.push('-loop', '1', '-framerate', '24', '-i', actorPath);
          args.push('-i', audioPath, '-filter_complex', composite, '-map', '[vout]', '-map', audioIndex + ':a:0',
            '-t', String(duration), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25',
            '-pix_fmt', 'yuv420p', '-af', 'highpass=f=85,lowpass=f=11000,equalizer=f=180:t=q:w=1:g=-1.5,equalizer=f=2800:t=q:w=1:g=2.2,acompressor=threshold=-20dB:ratio=2.2:attack=18:release=140:makeup=2,alimiter=limit=0.95,loudnorm=I=-16:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.18,afade=t=out:st=' + Math.max(0.2, duration - 0.18).toFixed(3) + ':d=0.18',
            '-c:a', 'aac', '-b:a', '160k', '-shortest', clipPath);
          reportProgress({ phase: 'Director inteligente: escenario, personajes y actuación de la toma ' + take.number, progress: 8 + Math.round(index / payload.takes.length * 75) });
          await runFfmpeg(args);
          clips.push(clipPath);
        }
        reportProgress({ phase: 'Uniendo las tomas en un solo MP4', progress: 88 });
        const listPath = join(workDir, 'takes.txt');
        await writeFile(listPath, clips.map((file) => "file '" + file.replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
        await mkdir(outputDir, { recursive: true });
        const outputPath = join(outputDir, jobId + '.mp4');
        const durationSeconds = tracks.reduce((sum, item) => sum + (item.cues || []).reduce((max, cue) => Math.max(max, Number(cue.endSeconds) || 0), 0) + 0.8, 0);
        await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fade=t=in:st=0:d=0.18,fade=t=out:st=' + Math.max(0.2, durationSeconds - 0.18).toFixed(3) + ':d=0.18', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', outputPath]);
        reportProgress({ phase: 'MP4 terminado con voces y personajes 2D animados', progress: 99 });
        return { url: publicBaseUrl.replace(/\/+$/, '') + '/api/jobs/' + jobId + '/video', filePath: outputPath, mimeType: 'video/mp4', durationSeconds };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}
