import { useEffect, useRef, useState } from 'react';

const SECONDS = 5;
const ALLOWED_COUNTS = [2, 3, 6];
const VOICES = {
  RUBEN: { voice: 'Miguel', color: '#ff9a42' },
  LUISA: { voice: 'Maria', color: '#ff6f9c' },
  ALVARO: { voice: 'Ricardo', color: '#83d67a' },
  PLATANO: { voice: 'Miguel', color: '#ffd45c' },
};

const emptyShots = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, image: null, preview: '', script: '' }));

function scriptLines(script) {
  const regex = /^\s*(?:TOMA\s*\d+\s*)?\[?\s*(RUB[EÉ]N|LU[IÍ]SA|[ÁA]LVARO|PL[AÁ]TANO)\s*\]?\s*:\s*(.+)$/gim;
  return [...script.matchAll(regex)].map((match) => ({
    voice: match[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(),
    text: match[2].trim(),
  }));
}

function App() {
  const [count, setCount] = useState(3);
  const [shots, setShots] = useState(() => emptyShots(3));
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const canvasRef = useRef(null);

  useEffect(() => () => {
    shots.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  // Keep the URLs owned by this component and release them on unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearVideo() {
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return ''; });
    setError('');
    setStatus('');
  }

  function updateCount(value) {
    const next = Number(value);
    setShots((old) => {
      old.forEach((shot) => shot.preview && URL.revokeObjectURL(shot.preview));
      return emptyShots(next);
    });
    setScript('');
    setCount(next);
    clearVideo();
  }

  function updateScript(value) {
    setScript(value);
    const entries = value.split(/\r?\n/);
    setShots((old) => old.map((shot, index) => ({ ...shot, script: entries[index] || '' })));
    clearVideo();
  }

  function updateShotScript(index, value) {
    setShots((old) => {
      const next = old.map((shot, i) => i === index ? { ...shot, script: value } : shot);
      setScript(next.map((shot) => shot.script).join('\n'));
      return next;
    });
    clearVideo();
  }

  function setImage(index, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Elige un archivo de imagen.'); return; }
    setShots((old) => old.map((shot, i) => {
      if (i !== index) return shot;
      if (shot.preview) URL.revokeObjectURL(shot.preview);
      return { ...shot, image: file, preview: URL.createObjectURL(file) };
    }));
    clearVideo();
  }

  async function createVideo() {
    clearVideo();
    if (!script.trim()) { setError('Escribe el guion antes de generar el video.'); return; }
    const lines = scriptLines(script);
    if (lines.length !== count) {
      setError(`Escribe exactamente ${count} líneas de diálogo, una por toma, con el personaje al inicio (por ejemplo: RUBEN: Hola).`);
      return;
    }
    const missingImage = shots.findIndex((shot) => !shot.image);
    if (missingImage >= 0) { setError(`Falta la foto de la toma ${missingImage + 1}.`); return; }
    if (!window.MediaRecorder || !canvasRef.current?.captureStream) {
      setError('Este navegador no permite exportar video. Prueba Chrome, Edge o Safari actualizado.');
      return;
    }

    setBusy(true);
    let recorder;
    let stream;
    let frameId;
    let audioContext;
    const stopAudio = [];
    try {
      const loaded = await Promise.all(shots.map((shot) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`No se pudo abrir la foto de la toma ${shot.id}.`));
        image.src = shot.preview;
      })));
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const canvasStream = canvas.captureStream(30);

      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      await audioContext.resume();
      const destination = audioContext.createMediaStreamDestination();
      stream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...destination.stream.getAudioTracks(),
      ]);

      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Este navegador no permite exportar video. Prueba Chrome o Edge actualizado.');

      let currentShot = 0;
      let shotStart = performance.now();
      const draw = (now = performance.now()) => {
        const image = loaded[currentShot];
        const elapsed = Math.min((now - shotStart) / (SECONDS * 1000), 1);
        const mode = currentShot % 3;
        const breath = Math.sin(elapsed * Math.PI * 3.2);
        let zoom = 1;
        let panX = 0;
        let panY = 0;

        if (mode === 0) {
          zoom = 1.04 + Math.sin(elapsed * Math.PI * 2) * 0.055;
          panX = Math.sin(elapsed * Math.PI * 2) * 24;
          panY = breath * 7;
        } else if (mode === 1) {
          zoom = 1.06 + Math.sin(elapsed * Math.PI) * 0.08;
          panX = Math.sin(elapsed * Math.PI * 1.5) * 42;
          panY = Math.cos(elapsed * Math.PI * 2) * 10;
        } else {
          zoom = 1.03 + (elapsed * 0.11);
          panX = Math.cos(elapsed * Math.PI * 2) * 34;
          panY = breath * 12;
        }

        ctx.fillStyle = '#111014';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const cover = Math.max(canvas.width / image.width, canvas.height / image.height);
        const baseWidth = image.width * cover;
        const baseHeight = image.height * cover;
        const width = baseWidth * zoom;
        const height = baseHeight * zoom;
        ctx.drawImage(image, (canvas.width - width) / 2 + panX, (canvas.height - height) / 2 + panY, width, height);
        ctx.fillStyle = 'rgba(16, 15, 20, .72)';
        ctx.fillRect(0, canvas.height - 132, canvas.width, 132);
        ctx.fillStyle = VOICES[lines[currentShot].voice].color;
        ctx.font = '700 30px system-ui, sans-serif';
        ctx.fillText(lines[currentShot].voice, 48, canvas.height - 80);
        ctx.fillStyle = '#fff';
        ctx.font = '24px system-ui, sans-serif';
        const caption = lines[currentShot].text;
        ctx.fillText(caption.length > 78 ? `${caption.slice(0, 75)}…` : caption, 48, canvas.height - 38);
        if (recorder?.state === 'recording') frameId = requestAnimationFrame(draw);
      };

      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error('Falló la grabación del video.'));
      });
      recorder.start(250);
      draw();
      setStatus(`Generando ${count} tomas con voces MP3 integradas.`);

      for (let index = 0; index < count; index += 1) {
        currentShot = index;
        shotStart = performance.now();

        const voice = VOICES[lines[index].voice];
        const response = await fetch(`https://api.streamelements.com/kappa/v2/speech?voice=${encodeURIComponent(voice.voice)}&text=${encodeURIComponent(lines[index].text)}`);
        if (!response.ok) throw new Error(`No se pudo generar la voz MP3 de la toma ${index + 1}.`);
        const mp3 = await response.blob();
        const mp3Url = URL.createObjectURL(mp3);
        const audio = new Audio(mp3Url);
        audio.crossOrigin = 'anonymous';
        const source = audioContext.createMediaElementSource(audio);
        source.connect(destination);

        await new Promise((resolve, reject) => {
          audio.onended = resolve;
          audio.onerror = () => reject(new Error(`No se pudo reproducir la voz MP3 de la toma ${index + 1}.`));
          audio.play().catch(reject);
          stopAudio.push(() => { audio.pause(); URL.revokeObjectURL(mp3Url); });
        });
        URL.revokeObjectURL(mp3Url);

        await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, (SECONDS * 1000) - (performance.now() - shotStart)));
      }

      if (recorder.state === 'recording') recorder.stop();
      await finished;
      if (frameId) cancelAnimationFrame(frameId);
      stream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      await audioContext.close();
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size || !chunks.length) throw new Error('No se pudo crear el archivo de video.');
      setVideoUrl(URL.createObjectURL(blob));
      setStatus(`Video listo: ${count} tomas, ${count * SECONDS} segundos. Voces MP3 integradas dentro del archivo.`);
    } catch (caught) {
      console.error(caught);
      stopAudio.forEach((stop) => stop());
      if (recorder?.state === 'recording') recorder.stop();
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (audioContext?.state !== 'closed') audioContext?.close();
      setError(caught.message || 'No se pudo generar el video.');
      setStatus('');
    } finally {
      if (frameId) cancelAnimationFrame(frameId);
      setBusy(false);
    }
  }

  const lines = scriptLines(script);
