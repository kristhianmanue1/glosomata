// Fallo del hijo whisper-server AL ARRANCAR (hallazgo Codex/Malintzin,
// servidor.mjs:658): `error` de spawn y «vivo pero sin escuchar» deben
// tumbar el envoltorio (exit != 0) para que Restart=on-failure actúe.
// Hermético: hijos falsos, sin whisper real, sin audio ni cifras reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync,
  existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as demora } from 'node:timers/promises';
import { crearServidor } from '../services/stt-turbo/servidor.mjs';

const dir = mkdtempSync(join(tmpdir(), 'glosomata-stt-arranque-'));
const modelo = join(dir, 'modelo-falso.bin');
const tokens = join(dir, 'tokens');
writeFileSync(modelo, 'modelo-falso');
writeFileSync(tokens, 'token-falso-arranque\n');
chmodSync(tokens, 0o600);

function puertoLibre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function hijoFalso(nombre, cuerpo) {
  const ruta = join(dir, nombre);
  writeFileSync(ruta, `#!/usr/bin/env node\n${cuerpo}\n`);
  chmodSync(ruta, 0o755);
  return ruta;
}

const envBase = (bin, extra = {}) => ({ ...process.env,
  STT_TURBO_TOKENS: tokens, STT_TURBO_WHISPER_BIN: bin,
  STT_TURBO_MODEL: modelo, STT_TURBO_LOCK: 'none', ...extra });

async function esperar(cond, topeMs) {
  const fin = Date.now() + topeMs;
  while (Date.now() < fin) {
    if (cond()) return true;
    await demora(20);
  }
  return cond();
}

const vivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

test('hijo inexistente: el evento error baja el envoltorio y healthz deja de ser sano', async () => {
  let bajas = 0;
  const srv = crearServidor(envBase(join(dir, 'no-existe')),
    { alMorirHijo: () => { bajas++; } });
  await srv.iniciar();
  assert.ok(await esperar(() => bajas > 0, 3000), 'no se llamó alMorirHijo');
  assert.equal(bajas, 1, 'idempotente: error y exit no duplican la baja');
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  const { port } = srv.server.address();
  const r = await fetch(`http://127.0.0.1:${port}/healthz`);
  assert.equal(r.status, 503);
  await r.text();
  await srv.cerrar();
});

test('hijo vivo que no escucha: se mata y se baja el envoltorio', async () => {
  const pidfile = join(dir, 'mudo.pid');
  const bin = hijoFalso('mudo',
    `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(pidfile)}, String(process.pid));
setTimeout(() => {}, 600000);`);
  let bajas = 0;
  const srv = crearServidor(envBase(bin),
    { alMorirHijo: () => { bajas++; }, topeArranqueMs: 400 });
  await srv.iniciar();
  assert.ok(await esperar(() => bajas > 0, 4000),
    'no se bajó el envoltorio tras el tope');
  assert.equal(bajas, 1);
  const pid = Number(readFileSync(pidfile, 'utf8'));
  assert.ok(await esperar(() => !vivo(pid), 3000), 'el hijo mudo sigue vivo');
  await srv.cerrar();
});

test('cierre deliberado no cuenta como caída del hijo', async () => {
  const bin = hijoFalso('sano',
    `import http from 'node:http';
const i = process.argv.indexOf('--port');
http.createServer((q, s) => { s.writeHead(200); s.end('ok'); })
  .listen(Number(process.argv[i + 1]), '127.0.0.1');`);
  let bajas = 0;
  const srv = crearServidor(envBase(bin,
    { STT_TURBO_INTERNAL_PORT: String(await puertoLibre()) }),
  { alMorirHijo: () => { bajas++; } });
  await srv.iniciar();
  await demora(300);
  await srv.cerrar();
  await demora(300);
  assert.equal(bajas, 0);
});

test('subproceso: binario del hijo inexistente → exit != 0 y stderr sin contenido', async () => {
  const puerto = await puertoLibre();
  const stderr = [];
  const proc = spawn(process.execPath, ['services/stt-turbo/servidor.mjs'],
    { env: envBase(join(dir, 'tampoco-existe'),
      { STT_TURBO_PORT: String(puerto) }) });
  proc.stderr.on('data', (t) => stderr.push(t));
  const { code } = await Promise.race([
    new Promise((resolve) => proc.once('close', (c) => resolve({ code: c }))),
    demora(10000).then(() => ({ code: 'timeout' }))]);
  if (code === 'timeout') proc.kill('SIGKILL');
  const texto = Buffer.concat(stderr).toString('utf8');
  assert.ok(typeof code === 'number' && code !== 0,
    `debía salir con código != 0 (salió: ${code})`);
  assert.ok(texto.includes('hijo_spawn_error'));
  assert.ok(texto.includes('envoltorio_baja'));
  assert.ok(!texto.includes('token-falso-arranque'));
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
