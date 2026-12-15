// Guardado acotado del WAV de `speak --out` (ADR-015). Única vía por la
// que el proyecto escribe audio persistente. Sin registrar texto ni audio;
// los errores sólo llevan códigos de la taxonomía y una `causa` cerrada.

import { createHash, randomBytes } from 'node:crypto';
import { isAbsolute, resolve, dirname, basename, join } from 'node:path';
import { lstat, realpath, stat, open, readFile, rename, rm }
  from 'node:fs/promises';

const MAX_RUTA = 1024;
const MAX_WAV = 16 * 1024 * 1024;

// Adaptadores que sintetizan a un WAV temporal antes de reproducir.
// `say` reproduce directo (sin archivo): no admite --out.
export const ADAPTADORES_WAV = new Set(['piper', 'kokoro', 'phonon_ollama',
  'lfm3']);

function rechazo(causa) {
  return Object.assign(new Error('usage'), { code: 'usage', causa });
}

// Valida la ruta ANTES de sintetizar. Fail-closed: ruta absoluta y
// normalizada, extensión .wav, carpeta contenedora ya existente, real
// (ningún componente es enlace simbólico), propia y no escribible por
// grupo/otros; el archivo no es enlace y no existe salvo --force.
export async function validarRutaSalida(ruta, { force = false } = {}) {
  if (typeof ruta !== 'string' || ruta.length === 0 || ruta.length > MAX_RUTA
    || ruta.includes('\0')) throw rechazo('out_invalida');
  if (!isAbsolute(ruta) || resolve(ruta) !== ruta
    || !ruta.toLowerCase().endsWith('.wav')) throw rechazo('out_invalida');
  const carpeta = dirname(ruta);
  let real;
  let st;
  try {
    real = await realpath(carpeta);
    st = await stat(carpeta);
  } catch {
    throw rechazo('out_carpeta_ausente');
  }
  if (real !== carpeta) throw rechazo('out_enlace_simbolico');
  if (!st.isDirectory() || st.uid !== process.getuid()
    || (st.mode & 0o022) !== 0) throw rechazo('out_carpeta_insegura');
  let destino = null;
  try {
    destino = await lstat(ruta);
  } catch (e) {
    if (e.code !== 'ENOENT') throw rechazo('out_invalida');
  }
  if (destino) {
    if (destino.isSymbolicLink()) throw rechazo('out_enlace_simbolico');
    if (!destino.isFile()) throw rechazo('out_invalida');
    if (!force) throw rechazo('out_existe');
  }
  return ruta;
}

// Recorre los chunks RIFF. Tolerante al tamaño de `data` declarado de
// más (streaming de Ollama emite 0xffffffff): la duración sale de los
// bytes presentes. Devuelve null si no es PCM 16-bit utilizable.
export function infoWav(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF'
    || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const tam = buf.readUInt32LE(off + 4);
    if (id === 'fmt ' && tam >= 16 && off + 8 + tam <= buf.length) {
      fmt = { formato: buf.readUInt16LE(off + 8),
        canales: buf.readUInt16LE(off + 10),
        tasa: buf.readUInt32LE(off + 12),
        bits: buf.readUInt16LE(off + 22) };
    } else if (id === 'data') {
      if (!fmt || fmt.formato !== 1 || fmt.bits !== 16 || fmt.canales < 1
        || fmt.tasa < 1) return null;
      const inicio = off + 8;
      const bytes = Math.min(tam, buf.length - inicio);
      const marco = fmt.canales * 2;
      if (bytes < marco) return null;
      return { sample_rate: fmt.tasa, canales: fmt.canales,
        inicioData: inicio, bytesData: bytes - (bytes % marco),
        declaradoOk: inicio + tam <= buf.length };
    }
    off += 8 + tam + (tam % 2);
  }
  return null;
}

// Si la cabecera declara más de lo recibido, la corrige para que ffmpeg
// y cualquier lector vean un WAV íntegro. No toca las muestras.
function normalizar(buf, info) {
  if (info.declaradoOk) return buf;
  const salida = Buffer.from(buf.subarray(0, info.inicioData + info.bytesData));
  salida.writeUInt32LE(salida.length - 8, 4);
  salida.writeUInt32LE(info.bytesData, info.inicioData - 4);
  return salida;
}

// Lee el WAV temporal, lo valida y lo escribe en `ruta` con 0600. Sin
// --force usa O_EXCL (no sigue enlaces ni pisa nada); con --force escribe
// un temporal hermano y renombra (atómico), tras repetir la comprobación
// de que el destino no es un enlace.
export async function guardarWav(tmpWav, ruta, { force = false } = {}) {
  await validarRutaSalida(ruta, { force });
  const crudo = await readFile(tmpWav);
  if (crudo.length > MAX_WAV) {
    throw Object.assign(new Error('tts_failed'), { code: 'tts_failed' });
  }
  const info = infoWav(crudo);
  if (!info) throw Object.assign(new Error('tts_failed'), { code: 'tts_failed' });
  const wav = normalizar(crudo, info);
  if (!force) {
    const h = await open(ruta, 'wx', 0o600).catch(() => {
      throw rechazo('out_existe');
    });
    try {
      await h.writeFile(wav);
    } catch (e) {
      await h.close().catch(() => {});
      await rm(ruta, { force: true }).catch(() => {});
      throw e;
    }
    await h.close();
  } else {
    const hermano = join(dirname(ruta),
      `.${basename(ruta)}.${randomBytes(6).toString('hex')}.tmp`);
    const h = await open(hermano, 'wx', 0o600);
    try {
      await h.writeFile(wav);
      await h.close();
      const actual = await lstat(ruta).catch(() => null);
      if (actual?.isSymbolicLink()) throw rechazo('out_enlace_simbolico');
      await rename(hermano, ruta);
    } catch (e) {
      await h.close().catch(() => {});
      await rm(hermano, { force: true }).catch(() => {});
      throw e;
    }
  }
  const info2 = infoWav(wav);
  const bytesPorSeg = info2.sample_rate * info2.canales * 2;
  return { path: ruta, bytes: wav.length, sample_rate: info2.sample_rate,
    audio_ms: Math.round((info2.bytesData / bytesPorSeg) * 1000),
    sha256: createHash('sha256').update(wav).digest('hex') };
}
