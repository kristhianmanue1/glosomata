// speak --out (ADR-015): guardado acotado del WAV. Sin red, sin altavoces
// (afplay interceptado) y con texto inventado. Motor de prueba: piper con
// binario falso que emite PCM de ceros.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync,
  existsSync, statSync, symlinkSync, mkdirSync, readdirSync, realpathSync }
  from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { link as linkReal, rename } from 'node:fs/promises';
import { infoWav, guardarWav } from '../src/audio-out.mjs';

const RAIZ = new URL('..', import.meta.url).pathname;
const CLI = join(RAIZ, 'src', 'cli.mjs');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'gso-')));
const rt = mkdtempSync(join(tmpdir(), 'gsw-'));
const salida = join(base, 'salida');
mkdirSync(salida, { mode: 0o700 });
const bin = join(base, 'eco');
const binFalla = join(base, 'eco-falla');
const modelo = join(base, 'modelo.onnx');
const cfg = join(base, 'glosomata.json');
const afplay = join(base, 'afplay.log');
const arranque = join(base, 'arranque.log');
const preload = join(base, 'preload.mjs');
writeFileSync(modelo, '');
writeFileSync(bin, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.MARCADOR_ARRANQUE, 'x');
for await (const c of process.stdin) void c;
process.stdout.write(Buffer.alloc(44100));
`);
writeFileSync(binFalla, `#!/usr/bin/env node
for await (const c of process.stdin) void c;
process.exit(3);
`);
chmodSync(bin, 0o700);
chmodSync(binFalla, 0o700);
writeFileSync(preload, `import { createRequire, syncBuiltinESMExports } from 'node:module';
import { appendFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const real = cp.spawn;
cp.spawn = (cmd, args, opts) => {
  if (cmd === '/usr/bin/afplay') {
    appendFileSync(process.env.MARCADOR_AFPLAY, 'x\\n');
    const h = new EventEmitter();
    h.pid = 0; h.kill = () => true;
    h.stdin = new EventEmitter(); h.stdout = new EventEmitter();
    h.stderr = new EventEmitter();
    process.nextTick(() => h.emit('close', 0));
    return h;
  }
  return real(cmd, args, opts);
};
syncBuiltinESMExports();
`);
const kill = { type: 'subprocess_kill', target: 'process_group',
  max_latency_ms: 500 };
writeFileSync(cfg, JSON.stringify({ engines: { stt: {}, tts: [
  { id: 'eco', adapter: 'piper', bin, model: modelo, selected: true,
    kill_switch: kill },
  { id: 'eco-falla', adapter: 'piper', bin: binFalla, model: modelo,
    kill_switch: kill },
  { id: 'voz-say', adapter: 'say', kill_switch: kill },
] } }));
after(() => {
  rmSync(base, { recursive: true, force: true });
  rmSync(rt, { recursive: true, force: true });
});

const env = () => ({ ...process.env, GLOSOMATA_CONFIG: cfg,
  GLOSOMATA_RUNTIME: rt, MARCADOR_AFPLAY: afplay,
  MARCADOR_ARRANQUE: arranque });
function speak(args, input = '') {
  return spawnSync('node', ['--import', preload, CLI, 'speak', ...args],
    { encoding: 'utf8', input, cwd: RAIZ, env: env() });
}
const nuevo = (n) => join(salida, n);
const darwin = (t) => {
  if (process.platform === 'darwin') return false;
  t.skip('piper usa afplay (darwin)');
  return true;
};
const TEXTO = 'frase inventada de prueba cuarenta y dos';

test('speak --out guarda WAV 0600 con ruta, duración, tasa y sha256', (t) => {
  if (darwin(t)) return;
  rmSync(afplay, { force: true });
  const ruta = nuevo('uno.wav');
  const r = speak(['--engine', 'eco', '--text', TEXTO, '--out', ruta]);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.saved, true);
  assert.equal(o.played, false);
  assert.equal(o.path, ruta);
  assert.equal(o.sample_rate, 22050);
  assert.equal(o.audio_ms, 1000);
  const bytes = readFileSync(ruta);
  assert.equal(o.bytes, bytes.length);
  assert.equal(o.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  // sin reproducción ni eco del texto
  assert.equal(existsSync(afplay), false);
  assert.ok(!r.stdout.includes('cuarenta'));
  assert.ok(!r.stderr.includes('cuarenta'));
});

test('speak --out acepta --text-stdin', (t) => {
  if (darwin(t)) return;
  const ruta = nuevo('stdin.wav');
  const r = speak(['--text-stdin', '--out', ruta], TEXTO);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(ruta));
});

test('sin --force no sobrescribe; con --force reemplaza', (t) => {
  if (darwin(t)) return;
  const ruta = nuevo('existe.wav');
  writeFileSync(ruta, 'previo', { mode: 0o600 });
  let r = speak(['--text', TEXTO, '--out', ruta]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /out_existe/);
  assert.equal(readFileSync(ruta, 'utf8'), 'previo');
  r = speak(['--text', TEXTO, '--out', ruta, '--force']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(ruta).toString('ascii', 0, 4), 'RIFF');
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(salida).filter((f) => f.endsWith('.tmp')), []);
});

test('rutas inválidas fallan antes de sintetizar y no dejan archivo', (t) => {
  if (darwin(t)) return;
  const real = join(base, 'real');
  mkdirSync(real, { mode: 0o700 });
  const enlaceDir = join(base, 'enlace-dir');
  symlinkSync(real, enlaceDir);
  const objetivo = join(salida, 'objetivo.txt');
  writeFileSync(objetivo, 'intacto');
  const enlaceArchivo = nuevo('enlace.wav');
  symlinkSync(objetivo, enlaceArchivo);
  const abierta = join(base, 'abierta');
  mkdirSync(abierta);
  chmodSync(abierta, 0o777);
  const casos = [
    ['relativa', 'rel/x.wav', /out_invalida/],
    ['con ..', `${salida}/../x.wav`, /out_invalida/],
    ['no .wav', nuevo('x.mp3'), /out_invalida/],
    ['carpeta ausente', join(base, 'nada', 'x.wav'), /out_carpeta_ausente/],
    ['carpeta enlace', join(enlaceDir, 'x.wav'), /out_enlace_simbolico/],
    ['archivo enlace', enlaceArchivo, /out_enlace_simbolico/],
    ['carpeta abierta', join(abierta, 'x.wav'), /out_carpeta_insegura/],
  ];
  rmSync(arranque, { force: true });
  for (const [nombre, ruta, patron] of casos) {
    const r = speak(['--text', TEXTO, '--out', ruta, '--force']);
    assert.equal(r.status, 2, nombre);
    assert.match(r.stderr, patron, nombre);
  }
  assert.equal(existsSync(arranque), false, 'el sintetizador no debe arrancar');
  assert.equal(readFileSync(objetivo, 'utf8'), 'intacto');
  assert.deepEqual(readdirSync(real), []);
  assert.deepEqual(readdirSync(abierta), []);
});

test('--force y --play sin --out son usage; --out repetido también', (t) => {
  if (darwin(t)) return;
  assert.equal(speak(['--text', TEXTO, '--force']).status, 2);
  assert.equal(speak(['--text', TEXTO, '--play']).status, 2);
  assert.equal(speak(['--text', TEXTO, '--out', nuevo('a.wav'),
    '--out', nuevo('b.wav')]).status, 2);
  assert.equal(speak(['--text', TEXTO, '--out', nuevo('c.wav'),
    '--force', '--force']).status, 2);
});

test('--play reproduce además de guardar', (t) => {
  if (darwin(t)) return;
  rmSync(afplay, { force: true });
  const ruta = nuevo('play.wav');
  const r = speak(['--text', TEXTO, '--out', ruta, '--play']);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.saved, true);
  assert.equal(o.played, true);
  assert.equal(readFileSync(afplay, 'utf8').trim().split('\n').length, 1);
  assert.ok(existsSync(ruta));
});

test('motor que falla no deja archivo; motor sin WAV es not_supported', (t) => {
  if (darwin(t)) return;
  const ruta = nuevo('falla.wav');
  let r = speak(['--engine', 'eco-falla', '--text', TEXTO, '--out', ruta]);
  assert.equal(r.status, 1);
  assert.equal(existsSync(ruta), false);
  r = speak(['--engine', 'voz-say', '--text', TEXTO, '--out', nuevo('s.wav')]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not_supported/);
  assert.equal(existsSync(nuevo('s.wav')), false);
});

test('MCP no puede pedir escritura: out se ignora', (t) => {
  if (darwin(t)) return;
  const ruta = nuevo('mcp.wav');
  const r = spawnSync('node', ['--import', preload, '--input-type=module',
    '-e', `const o = await import('./src/ops.mjs');
const r = await o.speakMcp({ text: ${JSON.stringify(TEXTO)}, engine: 'eco',
  out: ${JSON.stringify(ruta)} });
console.log(JSON.stringify({ code: r.code, saved: r.data.saved }));`],
  { encoding: 'utf8', cwd: RAIZ, env: env() });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.code, 0);
  assert.equal(o.saved, undefined);
  assert.equal(existsSync(ruta), false);
});

test('infoWav/guardarWav: cabecera de streaming (0xffffffff) se normaliza', async () => {
  const pcm = Buffer.alloc(4800, 1);
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0); wav.writeUInt32LE(0xffffffff, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(0xffffffff, 40);
  pcm.copy(wav, 44);
  const info = infoWav(wav);
  assert.equal(info.sample_rate, 24000);
  assert.equal(info.bytesData, 4800);
  const tmp = join(base, 'stream.wav');
  writeFileSync(tmp, wav);
  const r = await guardarWav(tmp, nuevo('stream-out.wav'));
  assert.equal(r.audio_ms, 100);
  const sal = readFileSync(r.path);
  assert.equal(sal.readUInt32LE(4), sal.length - 8);
  assert.equal(sal.readUInt32LE(40), 4800);
  assert.equal(infoWav(Buffer.from('basura'.repeat(20))), null);
});

function wavDe(pcmBytes, { riff, data } = {}) {
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write('RIFF', 0); wav.writeUInt32LE(riff ?? 36 + pcmBytes, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(data ?? pcmBytes, 40);
  return wav;
}
const sinTemporales = () => readdirSync(salida).filter((f) => f.endsWith('.tmp'));

test('cabeceras: RIFF centinela con data finito y data desalineado se corrigen', async () => {
  const tmp = join(base, 'h1.wav');
  writeFileSync(tmp, wavDe(4800, { riff: 0xffffffff }));
  let r = await guardarWav(tmp, nuevo('h1-out.wav'));
  let sal = readFileSync(r.path);
  assert.equal(sal.readUInt32LE(4), sal.length - 8);
  assert.equal(sal.readUInt32LE(40), 4800);
  // mono 16-bit con data de 5 bytes: se alinea a 4 y duración coincide
  writeFileSync(tmp, wavDe(5, { riff: 0xffffffff }));
  r = await guardarWav(tmp, nuevo('h2-out.wav'));
  sal = readFileSync(r.path);
  assert.equal(sal.length, 44 + 4);
  assert.equal(sal.readUInt32LE(40), 4);
  assert.equal(sal.readUInt32LE(4), sal.length - 8);
  assert.equal(r.bytes, sal.length);
});

test('stop antes de publicar: no queda archivo ni temporal', async () => {
  const tmp = join(base, 'h3.wav');
  writeFileSync(tmp, wavDe(4800));
  const r = await guardarWav(tmp, nuevo('cancelado.wav'),
    { cancelado: () => true });
  assert.equal(r.cancelado, true);
  assert.equal(existsSync(nuevo('cancelado.wav')), false);
  assert.deepEqual(sinTemporales(), []);
});

test('publicación atómica: el destino aparece DESPUÉS de validar y link() lo detecta', async () => {
  const tmp = join(base, 'h4.wav');
  writeFileSync(tmp, wavDe(4800));
  const destino = nuevo('carrera.wav');
  let llamadas = 0;
  const fs = {
    link: async (a, b) => {
      llamadas++;
      writeFileSync(destino, 'ajeno');
      return linkReal(a, b);
    },
    rename: async () => assert.fail('no debe usarse rename sin --force'),
  };
  await assert.rejects(guardarWav(tmp, destino, { fs }),
    (e) => e.code === 'usage' && e.causa === 'out_existe');
  assert.equal(llamadas, 1);
  assert.equal(readFileSync(destino, 'utf8'), 'ajeno');
  assert.deepEqual(sinTemporales(), []);
});

test('stop se consulta de nuevo justo antes de publicar (límite de cancelación)', async () => {
  const tmp = join(base, 'h6.wav');
  writeFileSync(tmp, wavDe(4800));
  let n = 0;
  let publicado = false;
  const fs = { link: async () => { publicado = true; },
    rename: async () => { publicado = true; } };
  const r = await guardarWav(tmp, nuevo('limite.wav'),
    { cancelado: () => ++n === 2, fs });
  assert.equal(r.cancelado, true);
  assert.equal(n, 2);
  assert.equal(publicado, false);
  assert.equal(existsSync(nuevo('limite.wav')), false);
  assert.deepEqual(sinTemporales(), []);
});

test('limpieza: fallo de link no deja temporal; fallo al borrar el temporal retira el destino', async () => {
  const tmp = join(base, 'h7.wav');
  writeFileSync(tmp, wavDe(4800));
  const eio = Object.assign(new Error('io'), { code: 'EIO' });
  await assert.rejects(guardarWav(tmp, nuevo('l1.wav'),
    { fs: { link: async () => { throw eio; } } }),
  (e) => e.code === 'internal_error');
  assert.equal(existsSync(nuevo('l1.wav')), false);
  assert.deepEqual(sinTemporales(), []);
  // tras link(), el temporal es sustituido por una carpeta no vacía: su
  // borrado falla → no puede quedar `saved` con dos rutas
  const destino = nuevo('l2.wav');
  const fs = { link: async (a, b) => {
    await linkReal(a, b);
    rmSync(a);
    mkdirSync(a);
    writeFileSync(join(a, 'x'), 'x');
  }, rename };
  await assert.rejects(guardarWav(tmp, destino, { fs }),
    (e) => e.code === 'internal_error');
  assert.equal(existsSync(destino), false);
  for (const f of readdirSync(salida).filter((x) => x.endsWith('.tmp'))) {
    rmSync(join(salida, f), { recursive: true, force: true });
  }
});

test('ancestros: abierto sin sticky se rechaza; con sticky se acepta', async () => {
  const tmp = join(base, 'h8.wav');
  writeFileSync(tmp, wavDe(4800));
  const abierto = join(base, 'ancestro-abierto');
  mkdirSync(abierto);
  chmodSync(abierto, 0o777);
  const hijo = join(abierto, 'hijo');
  mkdirSync(hijo, { mode: 0o700 });
  await assert.rejects(guardarWav(tmp, join(hijo, 'x.wav')),
    (e) => e.causa === 'out_carpeta_insegura');
  assert.deepEqual(readdirSync(hijo), []);
  chmodSync(abierto, 0o1777);
  const r = await guardarWav(tmp, join(hijo, 'x.wav'));
  assert.ok(existsSync(r.path));
});

test('normalización recalcula byteRate y blockAlign', async () => {
  const wav = wavDe(4800);
  wav.writeUInt32LE(0, 28);
  wav.writeUInt16LE(0, 32);
  const tmp = join(base, 'h9.wav');
  writeFileSync(tmp, wav);
  const r = await guardarWav(tmp, nuevo('campos.wav'));
  const sal = readFileSync(r.path);
  assert.equal(sal.readUInt32LE(28), 48000);
  assert.equal(sal.readUInt16LE(32), 2);
});

test('modo 0600 aunque la umask lo restrinja; errores de sistema → internal_error', async () => {
  const tmp = join(base, 'h5.wav');
  writeFileSync(tmp, wavDe(4800));
  const previa = process.umask(0o277);
  let r;
  try {
    r = await guardarWav(tmp, nuevo('umask.wav'));
  } finally {
    process.umask(previa);
  }
  assert.equal(statSync(r.path).mode & 0o777, 0o600);
  // carpeta sin permiso de escritura: no es out_existe, es internal_error
  const solo = join(base, 'solo-lectura');
  mkdirSync(solo, { mode: 0o500 });
  try {
    await assert.rejects(guardarWav(tmp, join(solo, 'x.wav')),
      (e) => e.code === 'internal_error' && e.causa === undefined);
  } finally {
    chmodSync(solo, 0o700);
  }
});

test('stop durante la revalidación: no se llama a link ni rename, con y sin --force', async () => {
  const tmp = join(base, 'h10.wav');
  writeFileSync(tmp, wavDe(4800));
  for (const force of [false, true]) {
    let publicado = 0;
    let n = 0;
    const fs = { link: async () => { publicado++; },
      rename: async () => { publicado++; } };
    const r = await guardarWav(tmp, nuevo(`rev-${force}.wav`),
      { force, cancelado: () => ++n === 2, fs });
    assert.equal(r.cancelado, true, `force=${force}`);
    assert.equal(publicado, 0, `force=${force}`);
    assert.deepEqual(sinTemporales(), []);
  }
});

test('limpieza: cancelación con fallo al borrar el temporal no se oculta; ambos fallos juntos', async () => {
  const tmp = join(base, 'h11.wav');
  writeFileSync(tmp, wavDe(4800));
  const eio = Object.assign(new Error('io'), { code: 'EIO' });
  let intentos = 0;
  const fs = { rm: async (p) => {
    if (p.endsWith('.tmp')) { intentos++; throw eio; }
    rmSync(p, { force: true });
  } };
  // cancelación + fallo al borrar el temporal → internal_error explícito
  await assert.rejects(guardarWav(tmp, nuevo('c1.wav'),
    { cancelado: () => true, fs }),
  (e) => e.code === 'internal_error');
  assert.equal(intentos, 3, 'reintenta el borrado');
  // publicación por link + temporal imborrable: el destino se retira
  await assert.rejects(guardarWav(tmp, nuevo('c2.wav'), { fs }),
    (e) => e.code === 'internal_error');
  assert.equal(existsSync(nuevo('c2.wav')), false);
  for (const f of sinTemporales()) rmSync(join(salida, f), { force: true });
});

test('data finito mayor que los bytes disponibles → tts_failed; centinela se conserva', async () => {
  const tmp = join(base, 'h12.wav');
  writeFileSync(tmp, wavDe(4800, { data: 9000 }));
  await assert.rejects(guardarWav(tmp, nuevo('trunc.wav')),
    (e) => e.code === 'tts_failed');
  assert.equal(existsSync(nuevo('trunc.wav')), false);
  writeFileSync(tmp, wavDe(4800, { riff: 0xffffffff, data: 0xffffffff }));
  const r = await guardarWav(tmp, nuevo('centinela.wav'));
  assert.equal(r.audio_ms, 100);
});

test('CLI: EIO en la validación inicial y en la lectura del WAV → internal_error', (t) => {
  if (darwin(t)) return;
  const eio = join(base, 'preload-eio.mjs');
  writeFileSync(eio, `import { createRequire, syncBuiltinESMExports } from 'node:module';
const require = createRequire(import.meta.url);
const fsp = require('node:fs/promises');
const realpathReal = fsp.realpath;
const readFileReal = fsp.readFile;
const falla = () => Object.assign(new Error('io'), { code: 'EIO' });
if (process.env.FALLA_IO === 'realpath') {
  fsp.realpath = (p, ...r) => (p === process.env.CARPETA_IO
    ? Promise.reject(falla()) : realpathReal(p, ...r));
}
if (process.env.FALLA_IO === 'readFile') {
  fsp.readFile = (p, ...r) => (/\\/tts-[^/]*\\.wav$/.test(String(p))
    ? Promise.reject(falla()) : readFileReal(p, ...r));
}
syncBuiltinESMExports();
`);
  for (const modo of ['realpath', 'readFile']) {
    rmSync(arranque, { force: true });
    const ruta = nuevo(`eio-${modo}.wav`);
    const r = spawnSync('node', ['--import', preload, '--import', eio, CLI,
      'speak', '--text', TEXTO, '--out', ruta],
    { encoding: 'utf8', cwd: RAIZ,
      env: { ...env(), FALLA_IO: modo, CARPETA_IO: salida } });
    assert.equal(r.status, 1, `${modo}: ${r.stderr}`);
    assert.match(r.stderr, /internal_error/, modo);
    assert.doesNotMatch(r.stderr, /usage|tts_failed/, modo);
    assert.equal(existsSync(ruta), false, modo);
    assert.deepEqual(sinTemporales(), [], modo);
  }
});
