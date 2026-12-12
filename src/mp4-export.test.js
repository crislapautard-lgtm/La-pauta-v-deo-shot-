import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebCodecsMp4Capture, detectWebCodecsMp4Support } from './mp4-export.js';

test('detecta H.264/AAC cuando ambos codificadores los soportan', async () => {
  const seen = [];
  class VideoEncoderMock {
    static async isConfigSupported(config) {
      seen.push(['video', config]);
      return { supported: true };
    }
  }
  class AudioEncoderMock {
    static async isConfigSupported(config) {
      seen.push(['audio', config]);
      return { supported: true };
    }
  }
  const result = await detectWebCodecsMp4Support({
    width: 720, height: 1280, frameRate: 24, sampleRate: 48000,
    VideoEncoderClass: VideoEncoderMock, AudioEncoderClass: AudioEncoderMock,
  });
  assert.equal(result.supported, true);
  assert.equal(result.videoCodec, 'avc1.42E01F');
  assert.equal(result.audioCodec, 'mp4a.40.2');
  assert.equal(seen.length, 2);
});

test('selecciona un nivel H.264 mayor para 1080p vertical', async () => {
  let videoCodec = '';
  class VideoEncoderMock {
    static async isConfigSupported(config) {
      videoCodec = config.codec;
      return { supported: true };
    }
  }
  class AudioEncoderMock {
    static async isConfigSupported() { return { supported: true }; }
  }
  const result = await detectWebCodecsMp4Support({
    width: 1080, height: 1920, frameRate: 30,
    VideoEncoderClass: VideoEncoderMock, AudioEncoderClass: AudioEncoderMock,
  });
  assert.equal(result.supported, true);
  assert.equal(videoCodec, 'avc1.42E028');
});

test('usa WebM como alternativa cuando el dispositivo no codifica AAC', async () => {
  class VideoEncoderMock {
    static async isConfigSupported() { return { supported: true }; }
  }
  class AudioEncoderMock {
    static async isConfigSupported() { return { supported: false }; }
  }
  const result = await detectWebCodecsMp4Support({
    width: 480, height: 854, frameRate: 12,
    VideoEncoderClass: VideoEncoderMock, AudioEncoderClass: AudioEncoderMock,
  });
  assert.equal(result.supported, false);
  assert.match(result.reason, /AAC/);
});

test('devuelve no compatible cuando WebCodecs no existe', async () => {
  const result = await detectWebCodecsMp4Support({
    width: 480, height: 854, frameRate: 12,
    VideoEncoderClass: null, AudioEncoderClass: null,
  });
  assert.equal(result.supported, false);
});

test('conecta y finaliza la ruta MP4 WebCodecs con fuentes de vídeo y audio', async () => {
  let outputInstance;
  class VideoEncoderMock {
    static async isConfigSupported() { return { supported: true }; }
  }
  class AudioEncoderMock {
    static async isConfigSupported() { return { supported: true }; }
  }
  class FakeSource {
    constructor(track, options) {
      this.track = track;
      this.options = options;
      this.closed = false;
      this.errorPromise = new Promise(() => {});
    }
    close() { this.closed = true; }
  }
  class FakeOutput {
    constructor({ target }) { this.target = target; this.state = 'created'; outputInstance = this; }
    addVideoTrack(source, options) { this.videoSource = source; this.videoOptions = options; }
    addAudioTrack(source) { this.audioSource = source; }
    async start() { this.state = 'started'; }
    async finalize() { this.target.buffer = new Uint8Array([0, 1, 2, 3]).buffer; this.state = 'finalized'; }
    async cancel() { this.state = 'canceled'; }
  }
  class FakeTarget { constructor() { this.buffer = null; } }
  class FakeFormat {}
  class FakeQuality { constructor(options) { this.options = options; } }

  const capture = await createWebCodecsMp4Capture({
    videoStream: { getVideoTracks: () => [{ id: 'video' }] },
    audioStream: { getAudioTracks: () => [{ id: 'audio' }] },
    width: 480,
    height: 854,
    frameRate: 12,
    VideoEncoderClass: VideoEncoderMock,
    AudioEncoderClass: AudioEncoderMock,
    mediabunnyModule: {
      Output: FakeOutput,
      Mp4OutputFormat: FakeFormat,
      BufferTarget: FakeTarget,
      MediaStreamVideoTrackSource: FakeSource,
      MediaStreamAudioTrackSource: FakeSource,
      Quality: FakeQuality,
    },
  });

  assert.ok(capture);
  assert.equal(capture.mode, 'webcodecs-mp4');
  assert.equal(outputInstance.state, 'started');
  const blob = await capture.finish();
  assert.equal(blob.type, 'video/mp4');
  assert.equal(blob.size, 4);
  assert.equal(outputInstance.state, 'finalized');
  assert.equal(outputInstance.videoSource.closed, true);
  assert.equal(outputInstance.audioSource.closed, true);
});
