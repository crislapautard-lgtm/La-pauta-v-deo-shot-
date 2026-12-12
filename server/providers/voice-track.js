import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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

export function buildSrt(cues = []) {
  return cues.map((cue, index) => {
    const text = [cue.speaker, cue.text].filter(Boolean).join(': ').split('\r').join(' ').split('\n').join(' ').split('-->').join('→');
    return String(index + 1) + '\n' + srtTime(cue.startSeconds) + ' --> ' + srtTime(cue.endSeconds) + '\n' + text;
  }).join('\n\n') + '\n';
}

export function combineVoiceTracks(tracks = []) {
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
  let offsetSamples = 0;
  for (let index = 0; index < parsed.length; index += 1) {
    const part = parsed[index];
    chunks.push(part.pcm);
    for (const cue of part.cues) {
      cues.push({ ...cue, startSeconds: cue.startSeconds + offsetSamples / sampleRate, endSeconds: cue.endSeconds + offsetSamples / sampleRate });
    }
    offsetSamples += part.pcm.length / 2;
    if (index < parsed.length - 1) {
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
