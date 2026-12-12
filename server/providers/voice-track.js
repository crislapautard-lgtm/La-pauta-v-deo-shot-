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

export function buildSrt(cues = []) {
  return cues.map((cue, index) => {
    const text = [cue.speaker, cue.text].filter(Boolean).join(': ').replace(/[\r\n]+/g, ' ').replace(/-->/g, '→');
    return String(index + 1) + '\n' + srtTime(cue.startSeconds) + ' --> ' + srtTime(cue.endSeconds) + '\n' + text;
  }).join('\n\n') + '\n';
}

export async function muxSpanishVoiceTrack({ voiceTrack, videoPath, workDir, outputPath, durationSeconds, runFfmpeg }) {
  if (!voiceTrack?.dataUrl) return videoPath;
  const match = String(voiceTrack.dataUrl).match(/^data:audio\/wav;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error('La pista de voz debe ser un WAV Base64 válido.');
  const voicePath = join(workDir, 'dialogue-voice.wav');
  const subtitlesPath = join(workDir, 'dialogue-subtitles.srt');
  await writeFile(voicePath, Buffer.from(match[1], 'base64'));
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
