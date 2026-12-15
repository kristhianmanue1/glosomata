// Guardado acotado del WAV de `speak --out` (ADR-015). Única vía por la
// que el proyecto escribe audio persistente. Sin registrar texto ni audio;
// los errores sólo llevan códigos de la taxonomía y una `causa` cerrada.

import { createHash, randomBytes } from 'node:crypto';
import { isAbsolute, resolve, dirname, basename, join } from 'node:path';
import { lstat, realpath, open, readFile, rename, rm, link }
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

function internoError() {
  return Object.assign(new Error('internal_error'),
    { code: 'internal_error' });
}

// ENOENT/ENOTDIR son «ruta ausente» esperados; cualquier otro fallo de
// E/S (EIO, EACCES…) no es culpa de la ruta: internal_error.
function esAusente(e) {
  return e?.code === 'ENOENT' || e?.code === 'ENOTDIR';
}

// Cadena de ancestros protegida: cada componente del realpath es una
// carpeta cuyo dueño es este uid o root y que no admite escritura de
// grupo/otros, SALVO un ancestro con bit sticky (p. ej. /private/tmp).
// La carpeta final es estricta: sin escritura de grupo/otros ni sticky.
async function validarCadena(carpeta) {
  const uid = process.getuid();
  const partes = carpeta.split('/').filter(Boolean);
  let actual = '/';
  for (let k = 0; k <= partes.length; k++) {
    if (k > 0) actual = join(actual, partes[k - 1]);
    let st;
    try {
      st = await lstat(actual);
    } catch (e) {
      throw esAusente(e) ? rechazo('out_carpeta_ausente') : internoError();
    }
    if (st.isSymbolicLink()) throw rechazo('out_enlace_simbolico');
    const final = k === partes.length;
    const duenoOk = st.uid === uid || (!final && st.uid === 0);
    const abierta = (st.mode & 0o022) !== 0;
    const sticky = (st.mode & 0o1000) !== 0;
    if (!st.isDirectory() || !duenoOk
      || (abierta && (final || !sticky))) {
      throw rechazo('out_carpeta_insegura');
    }
  }
}

// Valida la ruta ANTES de sintetizar (y se repite justo antes de
// publicar). Fail-closed: ruta absoluta y normalizada, extensión .wav,
// carpeta existente y real (ningún componente es enlace simbólico) con
// cadena de ancestros protegida; el archivo no es enlace y no existe
// salvo --force.
export async function validarRutaSalida(ruta, { force = false } = {}) {
  if (typeof ruta !== 'string' || ruta.length === 0 || ruta.length > MAX_RUTA
    || ruta.includes('\0')) throw rechazo('out_invalida');
  if (!isAbsolute(ruta) || resolve(ruta) !== ruta
    || !ruta.toLowerCase().endsWith('.wav')) throw rechazo('out_invalida');
  const carpeta = dirname(ruta);
  let real;
  try {
    real = await realpath(carpeta);
  } catch (e) {
    throw esAusente(e) ? rechazo('out_carpeta_ausente') : internoError();
  }
  if (real !== carpeta) throw rechazo('out_enlace_simbolico');
  await validarCadena(carpeta);
  let destino = null;
  try {
    destino = await lstat(ruta);
  } catch (e) {
    if (e.code === 'ENOTDIR') throw rechazo('out_invalida');
    if (e.code !== 'ENOENT') throw internoError();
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
      fmt = { desde: off + 8, formato: buf.readUInt16LE(off + 8),
        canales: buf.readUInt16LE(off + 10),
        tasa: buf.readUInt32LE(off + 12),
        bits: buf.readUInt16LE(off + 22) };
    } else if (id === 'data') {
      if (!fmt || fmt.formato !== 1 || fmt.bits !== 16 || fmt.canales < 1
        || fmt.tasa < 1) return null;
      const inicio = off + 8;
      // sólo el centinela de streaming puede exceder lo recibido: un
      // tamaño finito mayor es un WAV truncado
      if (tam !== 0xffffffff && inicio + tam > buf.length) return null;
      const bytes = Math.min(tam, buf.length - inicio);
      const marco = fmt.canales * 2;
      if (bytes < marco) return null;
      return { sample_rate: fmt.tasa, canales: fmt.canales,
        fmtDesde: fmt.desde, inicioData: inicio, bytesData: bytes - (bytes % marco) };
    }
    off += 8 + tam + (tam % 2);
  }
  return null;
}

// Reconstruye siempre el WAV con tamaños coherentes: recorta a la
// alineación de marco de `data` (descarta bytes sueltos y chunks
// posteriores) y reescribe los tamaños RIFF y data. Cubre la variante de
// streaming (0xffffffff en uno o ambos) y cabeceras incoherentes. No
// toca las muestras.
function normalizar(buf, info) {
  const salida = Buffer.from(buf.subarray(0, info.inicioData + info.bytesData));
  salida.writeUInt32LE(salida.length - 8, 4);
  salida.writeUInt32LE(info.bytesData, info.inicioData - 4);
  // campos PCM derivados: se recalculan (un productor puede dejarlos en 0)
  salida.writeUInt32LE(info.sample_rate * info.canales * 2, info.fmtDesde + 8);
  salida.writeUInt16LE(info.canales * 2, info.fmtDesde + 12);
  return salida;
}

// Lee el WAV temporal, lo valida y lo publica en `ruta` con 0600.
// Siempre: temporal hermano 0600 (fchmod, inmune a umask) → cierre →
// revalidación de la ruta (realpath/lstat) → publicación atómica: link()
// (falla con EEXIST si el destino existe) sin --force; rename con --force.
// `cancelado()` se consulta antes de publicar (stop): si es cierto se
// descarta el temporal y se devuelve {cancelado:true}. Riesgo residual
// aceptado (ADR-015): la carpeta no es de escritura ajena, así que quien
// cambie un ancestro entre la revalidación y la publicación ya es el
// mismo uid.
// Borra con hasta 3 intentos; devuelve true si el archivo ya no existe.
async function borrar(rmFn, ruta) {
  for (let k = 0; k < 3; k++) {
    try {
      await rmFn(ruta);
      return true;
    } catch { /* se reintenta */ }
  }
  return false;
}

const FS_REAL = { link, rename, rm: (p) => rm(p, { force: true }) };

// `fs` permite inyectar fallos de E/S en pruebas; lo no inyectado es real.
export async function guardarWav(tmpWav, ruta, { force = false,
  cancelado = () => false, fs: fsInyectado = {} } = {}) {
  const fs = { ...FS_REAL, ...fsInyectado };
  await validarRutaSalida(ruta, { force });
  const crudo = await readFile(tmpWav).catch(() => {
    throw internoError();
  });
  if (crudo.length > MAX_WAV) {
    throw Object.assign(new Error('tts_failed'), { code: 'tts_failed' });
  }
  const info = infoWav(crudo);
  if (!info) throw Object.assign(new Error('tts_failed'), { code: 'tts_failed' });
  const wav = normalizar(crudo, info);
  const hermano = join(dirname(ruta),
    `.${basename(ruta)}.${randomBytes(6).toString('hex')}.tmp`);
  let creado = false; // sólo se borra un temporal que ESTA operación creó
  let abortado = false;
  let fallo = null;
  try {
    const h = await open(hermano, 'wx', 0o600);
    creado = true;
    try {
      await h.chmod(0o600);
      await h.writeFile(wav);
    } finally {
      await h.close();
    }
    if (cancelado()) {
      abortado = true;
    } else {
      await validarRutaSalida(ruta, { force });
      // Límite de cancelación: última consulta inmediatamente antes de
      // publicar; un stop posterior ya no alcanza a este WAV.
      if (cancelado()) {
        abortado = true;
      } else if (force) {
        await fs.rename(hermano, ruta);
        creado = false;
      } else {
        try {
          await fs.link(hermano, ruta);
        } catch (e) {
          throw e.code === 'EEXIST' ? rechazo('out_existe') : e;
        }
        // Si el temporal no se puede borrar habría dos rutas al audio:
        // se retira también el destino y la operación falla.
        if (await borrar(fs.rm, hermano)) {
          creado = false;
        } else {
          await borrar(fs.rm, ruta);
          throw internoError();
        }
      }
    }
  } catch (e) {
    fallo = e.causa || e.code === 'tts_failed' ? e : internoError();
  }
  // Limpieza: un fallo al borrar un archivo propio nunca se oculta.
  const limpio = !creado || await borrar(fs.rm, hermano);
  if (!limpio) throw internoError();
  if (fallo) throw fallo;
  if (abortado) return { cancelado: true };
  const info2 = infoWav(wav);
  const bytesPorSeg = info2.sample_rate * info2.canales * 2;
  return { path: ruta, bytes: wav.length, sample_rate: info2.sample_rate,
    audio_ms: Math.round((info2.bytesData / bytesPorSeg) * 1000),
    sha256: createHash('sha256').update(wav).digest('hex') };
}
