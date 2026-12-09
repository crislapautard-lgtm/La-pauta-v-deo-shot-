#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const help = `Genera voces en español para RUBEN, LUISA, ALVARO y PLATANO sin API y, opcionalmente, las mezcla con un video.

Uso:
  npm run voice:generate -- guion.txt [--salida voz.mp3] [--video video.mp4]

Etiquetas admitidas (también con corchetes): Ruben:, Luisa:, Alvaro: y Platano:.
Las líneas sin etiqueta continúan con el último personaje (RUBEN al principio).
Si eSpeak NG no está disponible, se intenta eSpeak clásico y, después, la voz del sistema operativo.
Al añadir audio, se ajusta al tiempo exacto del video; la duración del video no se alarga.
`;

const VOICES = {
  ruben: { espeak: 'es+m3', pitch: 30, rate: 145, say: 'Jorge', gender: 'Male' },
  luisa: { espeak: 'es+f3', pitch: 70, rate: 160, say: 'Paulina', gender: 'Female' },
  alvaro: { espeak: 'es', pitch: 45, rate: 145, say: 'Jorge', gender: 'Male' },
  platano: { espeak: 'es+m2', pitch: 38, rate: 150, say: 'Jorge', gender: 'Male' },
};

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
  let currentVoice = 'ruben';
  const labels = /^\[?\s*(ruben|rub[eé]n|luisa|lu[ií]sa|alvaro|[áa]lvaro|platano|pl[aá]tano)\s*\]?\s*:\s*(.*)$/i;
  const aliases = { 'rubén': 'ruben', 'luísa': 'luisa', 'álvaro': 'alvaro', 'plátano': 'platano' };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(labels);
    let content = line;
    if (match) {
      const label = match[1].toLowerCase();
      currentVoice = aliases[label] ?? label;
      content = match[2].trim();
    }
    if (content) segments.push({ voice: currentVoice, text: content });
  }
  return segments;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error((result.stderr || result.stdout || `${command} terminó con error`).trim());
    error.code = 'COMMAND_FAILED';
    throw error;
  }
  return result.stdout ?? '';
}

function tryRun(command, args, options = {}) {
  try { run(command, args, options); return true; } catch { return false; }
}

function makePowerShellScript(text, filePath, gender) {
  const quote = (value) => `'${value.replaceAll("'", "''")}'`;
  return [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    `$voices = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Gender.ToString() -eq ${quote(gender)} }`,
    'if ($voices.Count -gt 0) { $s.SelectVoice($voices[0].VoiceInfo.Name) }',
    `$s.SetOutputToWaveFile(${quote(filePath)})`,
    `$s.Speak(${quote(text)})`,
    '$s.Dispose()',
  ].join('; ');
}

async function synthesize(segment, outputPath, warnedFallbacks) {
  const voice = VOICES[segment.voice];
  const engines = [
    ['espeak-ng', ['-v', voice.espeak, '-s', String(voice.rate), '-p', String(voice.pitch), '-w', outputPath, segment.text]],
    ['espeak', ['-v', voice.espeak, '-s', String(voice.rate), '-p', String(voice.pitch), '-w', outputPath, segment.text]],
  ];
  for (const [command, args] of engines) {
    if (tryRun(command, args, { stdio: 'ignore' })) return command;
  }

  if (process.platform === 'darwin' && tryRun('say', ['-v', voice.say, '-r', String(Math.round(voice.rate * 1.8)), '-o', outputPath, segment.text], { stdio: 'ignore' })) {
    return 'voz integrada de macOS';
  }
  if (process.platform === 'win32') {
    const script = makePowerShellScript(segment.text, outputPath, voice.gender);
    if (tryRun('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore' })) return 'voz integrada de Windows';
  }

  throw new Error(`No se pudo generar audio para ${segment.voice.toUpperCase()}. eSpeak NG/clásico falló y no hay un sintetizador alternativo compatible. No se creará un video mudo.`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(help); return; }
  if (!options.input) throw new Error(`Indica el archivo del guion.\n\n${help}`);
  if (!options.output) throw new Error('Indica un nombre para el audio después de --salida.');

  const segments = parseScript(await readFile(options.input, 'utf8'));
  if (!segments.length) throw new Error('El guion no contiene texto para narrar.');

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'pauta-voz-'));
  const outputPath = path.resolve(options.output);
  const concatPath = path.join(tempDir, 'lista.txt');
  try {
    const concatEntries = [];
    let fallbackUsed = false;
    for (let i = 0; i < segments.length; i += 1) {
      const segment = segments[i];
      const wavName = `${String(i).padStart(4, '0')}.wav`;
      const wavPath = path.join(tempDir, wavName);
      console.log(`Generando segmento ${i + 1}/${segments.length} (${segment.voice.toUpperCase()})…`);
      const engine = await synthesize(segment, wavPath);
      if (!engine.startsWith('espeak')) fallbackUsed = true;
      concatEntries.push(`file '${wavName.replaceAll("'", "'\\''")}'`);
    }

    await writeFile(concatPath, `${concatEntries.join('\n')}\n`, 'utf8');
    run('ffmpeg', ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', concatPath, '-codec:a', 'libmp3lame', '-qscale:a', '3', outputPath]);
    console.log(`Audio creado: ${outputPath}`);
    if (fallbackUsed) console.warn('AVISO: eSpeak no estuvo disponible; se generó la voz con el sintetizador alternativo del sistema. Revisa la pronunciación antes de usar el video.');

    if (options.video) {
      const videoPath = path.resolve(options.video);
      const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath]).trim();
      const duration = Number.parseFloat(probe);
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('No se pudo determinar la duración del video; no se añadirá audio con una duración incorrecta.');
      const extension = path.extname(videoPath) || '.mp4';
      const outputVideo = path.join(path.dirname(videoPath), `${path.basename(videoPath, extension)}-con-voz.mp4`);
      run('ffmpeg', [
        '-hide_banner', '-y', '-i', videoPath, '-i', outputPath,
        '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac',
        '-af', `apad,atrim=0:${duration.toFixed(3)}`, '-t', duration.toFixed(3), '-movflags', '+faststart', outputVideo,
      ]);
      console.log(`Video con voz creado: ${outputVideo} (${duration.toFixed(3)} s; el audio se ajustó a la duración del video).`);
      if (fallbackUsed) console.warn('AVISO: el audio está incluido, pero se usó una voz alternativa porque eSpeak falló.');
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  if (error.code === 'ENOENT' && ['ffmpeg', 'ffprobe'].includes(error.path)) {
    console.error(`No encuentro ${error.path}. Instala FFmpeg (incluye ffprobe) y vuelve a intentarlo.`);
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});
