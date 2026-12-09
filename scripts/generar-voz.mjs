#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const help = `Genera voces en español sin API y, opcionalmente, las mezcla con un video.

Uso:
  npm run voice:generate -- guion.txt [--salida voz.mp3] [--video video.mp4]

En el guion, comienza cada diálogo con Narrador:, Mujer: o Hombre:.
Las líneas sin etiqueta continúan con la voz anterior (o Narrador al principio).
`;

function parseArgs(args) {
  const options = { input: '', output: 'voz.mp3', video: '' };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') return { ...options, help: true };
    if (arg === '--salida') options.output = args[++i] ?? '';
    else if (arg === '--video') options.video = args[++i] ?? '';
    else if (!arg.startsWith('-') && !options.input) options.input = arg;
    else throw new Error(`Opción no reconocida o valor faltante: ${arg}`);
  }
  return options;
}

function parseScript(text) {
  const segments = [];
  let currentVoice = 'narrador';
  const labels = /^(?:\[)?(narrador|voz neutra|mujer|femenina|hombre|masculina)(?:\])?\s*:\s*(.*)$/i;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(labels);
    let content = line;
    if (match) {
      const label = match[1].toLowerCase();
      currentVoice = ['mujer', 'femenina'].includes(label)
        ? 'mujer'
        : ['hombre', 'masculina'].includes(label)
          ? 'hombre'
          : 'narrador';
      content = match[2].trim();
    }
    if (content) segments.push({ voice: currentVoice, text: content });
  }
  return segments;
}

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(help);
    return;
  }
  if (!options.input) throw new Error(`Indica el archivo del guion.\n\n${help}`);
  if (!options.output) throw new Error('Indica un nombre para el MP3 después de --salida.');

  const scriptText = await readFile(options.input, 'utf8');
  const segments = parseScript(scriptText);
  if (!segments.length) throw new Error('El guion no contiene texto para narrar.');

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'pauta-voz-'));
  const outputPath = path.resolve(options.output);
  const concatPath = path.join(tempDir, 'lista.txt');

  try {
    const concatEntries = [];
    for (let i = 0; i < segments.length; i += 1) {
      const { voice, text } = segments[i];
      const wavName = `${String(i).padStart(4, '0')}.wav`;
      const wavPath = path.join(tempDir, wavName);
      const voiceName = voice === 'mujer' ? 'es+f3' : voice === 'hombre' ? 'es+m3' : 'es';
      console.log(`Generando segmento ${i + 1}/${segments.length} (${voice})…`);
      run('espeak-ng', ['-v', voiceName, '-s', '155', '-w', wavPath, text]);
      concatEntries.push(`file '${wavName}'`);
    }

    await writeFile(concatPath, `${concatEntries.join('\n')}\n`, 'utf8');
    run('ffmpeg', [
      '-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', concatPath,
      '-codec:a', 'libmp3lame', '-qscale:a', '3', outputPath,
    ]);
    console.log(`MP3 creado: ${outputPath}`);

    if (options.video) {
      const videoPath = path.resolve(options.video);
      const extension = path.extname(videoPath) || '.mp4';
      const outputVideo = path.join(path.dirname(videoPath), `${path.basename(videoPath, extension)}-con-voz.mp4`);
      run('ffmpeg', [
        '-hide_banner', '-y', '-i', videoPath, '-i', outputPath,
        '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac',
        '-af', 'apad', '-shortest', outputVideo,
      ]);
      console.log(`Video con voz creado: ${outputVideo}`);
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  if (error.code === 'ENOENT' && ['espeak-ng', 'ffmpeg'].includes(error.path)) {
    console.error(`No encuentro ${error.path}. Instala eSpeak NG y FFmpeg y vuelve a intentarlo.`);
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});
