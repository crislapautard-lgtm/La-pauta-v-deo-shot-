import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function srtTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return [hours, minutes, secs].map((value) => String(value).padStart(2, '0')).join(':') + ',' + String(millis).padStart(3, '0');
}

function decodeWavDataUrl(dataUrl, errorMessage) {
  const prefix = 'data:audio/wav;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) throw new Error(errorMessage);
  const encoded = dataUrl.slice(prefix.length);
  if (!new RegExp('^[A-Za-z0-9+/=]+$').test(encoded)) throw new Error(errorMessage);
  return Buffer.from(encoded, 'base64');
}

function wavDuration(wav) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE'
    || wav.toString('ascii', 36, 40) !== 'data' || wav.readUInt16LE(22) !== 1
    || wav.readUInt16LE(34) !== 16) {
    throw new Error('El motor de voz no produjo un WAV PCM mono de 16 bits compatible.');
  }
  const rate = wav.readUInt32LE(24);
  const bytes = wav.readUInt32LE(40);
  if (!rate || bytes < 2 || 44 + bytes > wav.length) throw new Error('El motor de voz produjo un WAV vacío o incompleto.');
  return bytes / (rate * 2);
}

export async function generateSpanishVoiceTracks(takes, characters, {
  workDir,
  espeakPath = process.env.ESPEAK_PATH || 'espeak-ng',
  runEspeak = (args) => execFileAsync(espeakPath, args, { timeout: 60000, maxBuffer: 1024 * 1024 }),
} = {}) {
  if (!workDir) throw new Error('Falta el directorio temporal para generar las voces.');
  const people = new Map(characters.map((person) => [person.id, person]));
  const tracks = [];
  for (let takeIndex = 0; takeIndex < takes.length; takeIndex += 1) {
    const utterances = [];
    const dialogues = takes[takeIndex].dialogues || [];
    for (let lineIndex = 0; lineIndex < dialogues.length; lineIndex += 1) {
      const line = dialogues[lineIndex];
      const person = people.get(line.characterId);
      if (!person) throw new Error('No se encontró el personaje asignado a una línea de voz.');
      const voiceId = String(person.voiceId || '');
      const feminine = ['Lupe', 'Penelope'].includes(voiceId);
      const pitch = feminine ? 68 : (voiceId === 'Sergio' ? 34 : voiceId === 'Enrique' ? 42 : 48);
      const speed = voiceId === 'Miguel' ? 145 : voiceId === 'Andres' ? 158 : 152;
      const output = join(workDir, 'voice-' + (takeIndex + 1) + '-' + (lineIndex + 1) + '.wav');
      try {
        await runEspeak(['-v', 'es', '-s', String(speed), '-p', String(pitch), '-a', '175', '-w', output, String(line.text)]);
      } catch (error) {
        const detail = error?.stderr?.toString?.().trim() || error?.message || 'error desconocido';
        throw new Error('No se pudo generar la voz española en el servidor. Comprueba que eSpeak NG esté instalado. ' + detail);
      }
      const wav = await readFile(output);
      const duration = wavDuration(wav);
      utterances.push({
        dataUrl: 'data:audio/wav;base64,' + wav.toString('base64'),
        cues: [{ speaker: person.name, text: line.text, startSeconds: 0, endSeconds: duration }],
      });
    }
    const combined = combineVoiceTracks(utterances);
    if (!combined) throw new Error('La toma ' + (takeIndex + 1) + ' no contiene voz para generar.');
    tracks.push(combined);
  }
  return tracks;
}

function wrapSubtitleLine(value, maxChars = 34) {
  const words = String(value || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

export function buildSrt(cues = []) {
  return cues.map((cue, index) => {
    const text = [cue.speaker, cue.text].filter(Boolean).join(': ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/-->/g, '→');
    return String(index + 1) + '\n' + srtTime(cue.startSeconds) + ' --> ' + srtTime(cue.endSeconds) + '\n' + wrapSubtitleLine(text);
  }).join('\n\n') + '\n';
}
export function combineVoiceTracks(tracks = [], { segmentDurationSeconds = 0 } = {}) {
  const usable = tracks.filter((track) => track?.dataUrl);
  if (!usable.length) return null;
  const chunks = [];
  const cues = [];
  let sampleRate = 0;
  const parsed = usable.map((track) => {
    const wav = decodeWavDataUrl(track.dataUrl, 'Una de las pistas de voz no es WAV Base64 válido.');
    if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE' || wav.toString('ascii', 36, 40) !== 'data') {
      throw new Error('El audio de voz no tiene una cabecera WAV PCM compatible.');
    }
    const rate = wav.readUInt32LE(24);
    const size = wav.readUInt32LE(40);
    if (wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16 || size % 2 !== 0 || 44 + size > wav.length) {
      throw new Error('La pista de voz debe ser WAV mono PCM de 16 bits.');
    }
    if (sampleRate && sampleRate !== rate) throw new Error('Las pistas de voz tienen frecuencias de muestreo diferentes.');
    sampleRate = rate;
    return { pcm: wav.subarray(44, 44 + size), cues: track.cues || [] };
  });
  const gap = Buffer.alloc(Math.round(sampleRate * 0.45) * 2);
  const targetSamples = Number(segmentDurationSeconds) > 0 ? Math.round(sampleRate * Number(segmentDurationSeconds)) : 0;
  let offsetSamples = 0;
  for (let index = 0; index < parsed.length; index += 1) {
    const part = parsed[index];
    const partSamples = part.pcm.length / 2;
    if (targetSamples && partSamples > targetSamples) throw new Error(`La voz de la toma ${index + 1} dura más de ${segmentDurationSeconds} segundos. Acorta el diálogo para que quepa en la escena.`);
    chunks.push(part.pcm);
    for (const cue of part.cues) {
      cues.push({ ...cue, startSeconds: cue.startSeconds + offsetSamples / sampleRate, endSeconds: cue.endSeconds + offsetSamples / sampleRate });
    }
    offsetSamples += partSamples;
    if (targetSamples) {
      const silenceSamples = targetSamples - partSamples;
      if (silenceSamples > 0) chunks.push(Buffer.alloc(silenceSamples * 2));
      offsetSamples += silenceSamples;
    } else if (index < parsed.length - 1) {
      chunks.push(gap);
      offsetSamples += gap.length / 2;
    }
  }
  const pcm = Buffer.concat(chunks);
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + pcm.length, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  return { dataUrl: 'data:audio/wav;base64,' + wav.toString('base64'), cues };
}

export async function muxSpanishVoiceTrack({ voiceTrack, videoPath, workDir, outputPath, durationSeconds, runFfmpeg }) {
  if (!voiceTrack?.dataUrl) return videoPath;
  const wav = decodeWavDataUrl(voiceTrack.dataUrl, 'La pista de voz debe ser un WAV Base64 válido.');
  const voicePath = join(workDir, 'dialogue-voice.wav');
  const subtitlesPath = join(workDir, 'dialogue-subtitles.srt');
  await writeFile(voicePath, wav);
  await writeFile(subtitlesPath, buildSrt(voiceTrack.cues || []), 'utf8');
  await runFfmpeg([
    '-y',
    '-i', videoPath,
    '-i', voicePath,
    '-i', subtitlesPath,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-map', '2:s:0',
    '-c:v', 'copy',
    '-af', 'apad',
    '-c:a', 'aac',
    '-b:a', '160k',
    '-c:s', 'mov_text',
    '-t', String(durationSeconds),
    '-movflags', '+faststart',
    outputPath,
  ]);
  return outputPath;
}
