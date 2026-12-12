import test from 'node:test';
import assert from 'node:assert/strict';
import { detectWebCodecsMp4Support } from './mp4-export.js';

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
