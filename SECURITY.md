# Seguridad

## Modelo

glosomata es un canal de voz **100% local**: sin APIs externas ni
telemetría. El adaptador Phonon experimental entrega el texto al daemon
de Ollama mediante loopback; la política de logs y retención de ese
daemon se evalúa por separado. Los temporales de glosomata viven en
directorio 0700 por usuario y se barren por edad (`src/canal.mjs`).

Propiedades declaradas (no negociables en PRs):

- **Sin retención**: lo que pasa por el canal no se guarda ni se loguea.
  Los logs llevan ids, códigos y duraciones — nunca texto del usuario.
  Los temporales viven en un directorio 0700 por usuario, se borran al
  cerrar cada operación y se barren por edad (`src/canal.mjs`).
- **Fail-closed**: motor sin `kill_switch` declarado no es seleccionable;
  sesión corrupta o expirada → error explícito, nunca éxito inferido.
- **Frontera GPL**: Piper corre como subprocess con texto por stdin;
  prohibido link dinámico y bundling (ADR-005).
- **Superficie mínima**: MCP escucha stdio heredado del orquestador; no
  abre socket ni servidor HTTP. Dos motores experimentales usan un
  cliente HTTP de loopback con URL fija y sin proxy ni redirecciones:
  Phonon hacia Ollama (ADR-010) y LFM3 hacia su gateway local en
  `127.0.0.1:8092` (ADR-011).

El texto pasa por subprocesses locales: `say`, `piper`,
`python`+Kokoro, `whisper-cli`, `ffmpeg`, `afplay` y `curl`: hacia Ollama
local (la voz predeterminada, Phonon) o, opcionalmente, hacia el gateway
local de LFM3. El modelo de
amenaza asume máquina de un solo usuario: no hay aislamiento entre
procesos del mismo usuario.

Limitación conocida del lock del canal: identifica al holder sólo por
pid. Un pid reciclado por otro proceso del usuario puede recibir la
señal de stop inocente o bloquear la adquisición (`channel_busy`
persistente). Mitigación manual: borrar
`$TMPDIR/glosomata-<uid>/canal.lock` cuando esté stale.

## Reportar una vulnerabilidad

Abre un **Security Advisory privado** en este repo (GitHub → Security →
Report a vulnerability), no un issue público. Incluye reproducción y
versión/commit. Si afecta la política de no-retención o la frontera GPL,
márcalo explícitamente.
