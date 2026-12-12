import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function createBalancedVideoPipeline({
  providers,
  publicBaseUrl = process.env.PUBLIC_BASE_URL,
  outputDir = process.env.VIDEO_OUTPUT_DIR || resolve('video-output'),
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  runFfmpeg = (args) => execFileAsync(ffmpegPath, args, { timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }),
} = {}) {
  if (!Array.isArray(providers) || providers.length < 2) throw new Error('El modo equilibrado necesita al menos dos proveedores configurados.');
  return {
    name: 'balanced:' + providers.map((provider) => provider.name).join('+'),
    async process(payload, { jobId, reportProgress }) {
      if (!publicBaseUrl || !/^https:\/\//i.test(publicBaseUrl)) throw new Error('Configura PUBLIC_BASE_URL con la dirección HTTPS pública del servidor.');
      const workDir = await mkdtemp(join(tmpdir(), 'pauta-balanced-'));
      const clips = [];
      let durationSeconds = 0;
      try {
        for (let index = 0; index < payload.takes.length; index += 1) {
          const take = payload.takes[index];
          const provider = providers[index % providers.length];
          const subJobId = jobId + '-take-' + (index + 1);
          reportProgress({
            phase: 'Toma ' + take.number + ' asignada a ' + provider.name,
            progress: Math.round(index / payload.takes.length * 90),
          });
          const result = await provider.process({
            ...payload,
            takes: [{ ...take, number: 1 }],
          }, {
            jobId: subJobId,
            reportProgress(update = {}) {
              const local = Math.max(0, Math.min(99, Number(update.progress) || 0));
              const overall = ((index + local / 100) / payload.takes.length) * 90;
              reportProgress({
                phase: 'Toma ' + take.number + ' · ' + provider.name + ' · ' + (update.phase || ''),
                progress: Math.min(89, Math.round(overall)),
              });
            },
          });
          if (!result?.filePath) throw new Error(provider.name + ' terminó la toma sin entregar el archivo MP4 local.');
          const clipPath = join(workDir, 'take-' + String(index + 1).padStart(2, '0') + '.mp4');
          await copyFile(result.filePath, clipPath);
          clips.push(clipPath);
          durationSeconds += Number(result.durationSeconds) || 30;
          await rm(result.filePath, { force: true });
        }

        reportProgress({ phase: 'Uniendo tomas generadas por los proveedores', progress: 93 });
        const listPath = join(workDir, 'takes.txt');
        await writeFile(listPath, clips.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
        await mkdir(outputDir, { recursive: true });
        const outputPath = join(outputDir, jobId + '.mp4');
        try {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath]);
        } catch {
          await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath]);
        }
        reportProgress({ phase: 'Vídeo final de varios proveedores listo', progress: 99 });
        return {
          url: publicBaseUrl.replace(/\/+$/, '') + '/api/jobs/' + jobId + '/video',
          filePath: outputPath,
          mimeType: 'video/mp4',
          durationSeconds,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
}
