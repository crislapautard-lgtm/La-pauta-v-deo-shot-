export function h264CodecFor(width, height, frameRate) {
  const macroblocksPerFrame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const macroblocksPerSecond = macroblocksPerFrame * frameRate;
  if (macroblocksPerSecond <= 108000) return 'avc1.42E01F';
  if (macroblocksPerSecond <= 245760) return 'avc1.42E028';
  if (macroblocksPerSecond <= 522240) return 'avc1.42E02A';
  return 'avc1.42E033';
}

export async function detectWebCodecsMp4Support({
  width,
  height,
  frameRate,
  sampleRate = 48000,
  videoBitrate = 2500000,
  audioBitrate = 128000,
  VideoEncoderClass = globalThis.VideoEncoder,
  AudioEncoderClass = globalThis.AudioEncoder,
} = {}) {
  if (typeof VideoEncoderClass?.isConfigSupported !== 'function'
    || typeof AudioEncoderClass?.isConfigSupported !== 'function') {
    return { supported: false, reason: 'WebCodecs no está disponible.' };
  }
  try {
    const videoCodec = h264CodecFor(width, height, frameRate);
    const [video, audio] = await Promise.all([
      VideoEncoderClass.isConfigSupported({
        codec: videoCodec,
        width,
        height,
        bitrate: videoBitrate,
        framerate: frameRate,
      }),
      AudioEncoderClass.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels: 2,
        bitrate: audioBitrate,
      }),
    ]);
    if (!video?.supported) return { supported: false, reason: 'Este navegador no puede codificar H.264 en esta resolución.' };
    if (!audio?.supported) return { supported: false, reason: 'Este navegador no puede codificar AAC.' };
    return { supported: true, videoCodec, audioCodec: 'mp4a.40.2' };
  } catch (error) {
    return { supported: false, reason: error?.message || 'No se pudo comprobar H.264/AAC.' };
  }
}

export async function createWebCodecsMp4Capture({
  videoStream,
  audioStream,
  width,
  height,
  frameRate,
  sampleRate = 48000,
  videoBitrate = 2500000,
  audioBitrate = 128000,
  VideoEncoderClass = globalThis.VideoEncoder,
  AudioEncoderClass = globalThis.AudioEncoder,
  mediabunnyModule = null,
} = {}) {
  const support = await detectWebCodecsMp4Support({
    width, height, frameRate, sampleRate, videoBitrate, audioBitrate,
    VideoEncoderClass, AudioEncoderClass,
  });
  if (!support.supported) return null;

  let output;
  let videoSource;
  let audioSource;
  let sourceError = null;
  try {
    const {
      Output,
      Mp4OutputFormat,
      BufferTarget,
      MediaStreamVideoTrackSource,
      MediaStreamAudioTrackSource,
      Quality,
    } = mediabunnyModule || await import('mediabunny');

    const videoTrack = videoStream?.getVideoTracks?.()[0];
    const audioTrack = audioStream?.getAudioTracks?.()[0];
    if (!videoTrack || !audioTrack) return null;

    output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target: new BufferTarget(),
    });
    videoSource = new MediaStreamVideoTrackSource(videoTrack, {
      codec: 'avc',
      fullCodecString: support.videoCodec,
      quality: new Quality({ bitrate: videoBitrate }),
      latencyMode: 'realtime',
      hardwareAcceleration: 'no-preference',
    });
    audioSource = new MediaStreamAudioTrackSource(audioTrack, {
      codec: 'aac',
      fullCodecString: support.audioCodec,
      quality: new Quality({ bitrate: audioBitrate }),
      transform: { sampleRate, numberOfChannels: 2 },
    });

    videoSource.errorPromise?.catch((error) => { sourceError = error; });
    audioSource.errorPromise?.catch((error) => { sourceError = error; });
    output.addVideoTrack(videoSource, { frameRate });
    output.addAudioTrack(audioSource);
    await output.start();

    let finished = false;
    return {
      mode: 'webcodecs-mp4',
      async finish() {
        if (sourceError) throw sourceError;
        videoSource.close();
        audioSource.close();
        await output.finalize();
        finished = true;
        if (sourceError) throw sourceError;
        const buffer = output.target.buffer;
        if (!buffer) throw new Error('El codificador MP4 no entregó el archivo final.');
        return new Blob([buffer], { type: 'video/mp4' });
      },
      async cancel() {
        try { videoSource.close(); } catch { /* Puede estar cerrado. */ }
        try { audioSource.close(); } catch { /* Puede estar cerrado. */ }
        if (!finished && output.state !== 'finalized' && output.state !== 'canceled') {
          await output.cancel();
        }
      },
    };
  } catch (error) {
    try { videoSource?.close(); } catch { /* Puede estar cerrado. */ }
    try { audioSource?.close(); } catch { /* Puede estar cerrado. */ }
    try {
      if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    } catch { /* Se conserva el fallback de MediaRecorder. */ }
    return null;
  }
}
