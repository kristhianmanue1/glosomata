// Despacho CLI v1 — imprime lo que las operaciones retornan.
// Exit codes: 0 ok; 1 error con código en stderr; 2 usage.

import { readFile } from 'node:fs/promises';
import { speakOp, listenOp, diarizeOp, stopOp, enginesOp, templatesOp, sessionOp,
  validateOp, doctorOp, configOp } from './ops.mjs';
import { listarDispositivos } from './devices.mjs';

// Fuente única de versión: package.json (C0.1). Lectura diferida y
// cacheada; sin hardcode en CLI ni en el serverInfo de MCP.
let manifiesto = null;
async function leerManifiesto() {
  manifiesto ??= JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  return manifiesto;
}

const USO = `uso: glosomata <comando> [opciones]

comandos:
  speak --text <str> [--engine <id>]   reproduce texto localmente
  speak --text-stdin [--engine <id>]   ídem; texto completo por stdin
                                       UTF-8 (excluye --text: argv no
                                       ve la locución)
  speak ... --out <ruta-abs.wav> [--force] [--play]
                                       guarda el WAV (0600) sin reproducir;
                                       ver ADR-015
  listen [--timeout <s>] [--device <nombre-exacto>]
                                       captura micrófono, imprime transcripción
  diarize --file <ruta-audio> [--embeddings] [--min-speakers N]
                                       [--max-speakers N]
                                       turnos de hablante del archivo (modo
                                       exclusivo; sin persistir nada; sin
                                       canal.lock) — requiere engines.diar;
                                       --embeddings añade la huella de voz
                                       por hablante (dato biométrico: sólo
                                       stdout; enmienda ADR-012 2026-11-17);
                                       hints de rango v1.7 (2026-11-24):
                                       enteros ≥ 1 con min ≤ max — acotan el
                                       conteo (K-Means forzado si el
                                       automático queda fuera del rango), no
                                       garantizan exactitud
  stop                                 interrumpe la operación de canal activa
                                       (y la diarización en curso de su
                                       runtime, vía registro de esperador)
  engines                              lista disponibilidad y selección
  version                              nombre y versión del paquete
  doctor                               diagnóstico de instalación (JSON)
  templates [--list | --show <id>]     plantillas base
  session new [--template <id>]        acuña sesión efímera (stdout)
  validate --session <archivo> --text <str>
                                       evalúa texto contra plantilla+turno

  config list                          matriz tal cual en disco (JSON crudo)
  config get <engines|constraints>     sección de la matriz
  config validate [--file <ruta>]      veredicto: estructura + probes
  config set <archivo-json>            replace atómico validado + backup

  devices                              inventario de audio del host local
                                       (sólo lectura; sin flags: cualquier
                                       argumento extra → usage)

errores: engine_unavailable tts_failed stt_failed mic_denied mic_timeout
  template_invalid not_found text_too_long session_invalid session_expired
  session_abandoned channel_busy not_supported config_unreadable
  config_write_failed usage internal_error audio_device_error
  devices_unavailable diar_failed`;

const COMANDOS = Object.create(null);
Object.assign(COMANDOS, {
  speak: (a) => speakOp(a),
  listen: (a) => listenOp(a),
  diarize: (a) => diarizeOp(a),
  stop: () => stopOp(),
  engines: () => enginesOp(),
  doctor: () => doctorOp(),
  version: async () => {
    const pkg = await leerManifiesto();
    return { code: 0, data: { name: pkg.name, version: pkg.version } };
  },
  templates: (a) => (a[0] === '--list' || a.includes('--list') || a.length === 0 || a[0]?.startsWith('--')
    ? templatesOp(a.filter((x) => x !== '--list'))
    : { code: 2, data: { error: 'usage' } }),
  session: (a) => sessionOp(a),
  validate: (a) => validateOp(a),
  config: (a) => configOp(a),
  // superficie NUEVA estricta (contrato-hardware-v1): sin flags; nada
  // hereda la tolerancia legacy — cualquier argumento extra → usage
  devices: (a) => (a.length === 0
    ? listarDispositivos()
    : { code: 2, data: { error: 'usage' } }),
});

export async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help') {
    process.stdout.write(`${USO}\n`);
    return 0;
  }
  const fn = Object.prototype.hasOwnProperty.call(COMANDOS, cmd)
    ? COMANDOS[cmd]
    : null;
  if (!fn) {
    process.stderr.write(`glosomata: comando desconocido: ${cmd}\n\n${USO}\n`);
    return 2;
  }
  const r = await fn(rest);
  if (r.code === 2) {
    process.stderr.write(`glosomata: ${r.data.error}${r.data.causa ? ` (${r.data.causa})` : ''}\n`);
    return 2;
  }
  if (r.code === 0) {
    if (r.data !== undefined) process.stdout.write(`${JSON.stringify(r.data, null, 2)}\n`);
    return 0;
  }
  if (r.data?.error) {
    const { error, ...resto } = r.data;
    process.stderr.write(`glosomata: ${error}${Object.keys(resto).length ? ` (${JSON.stringify(resto)})` : ''}\n`);
    return r.code;
  }
  // resultado no-ok sin campo error (p.ej. interrupted): datos por stdout
  process.stdout.write(`${JSON.stringify(r.data, null, 2)}\n`);
  return r.code;
}
