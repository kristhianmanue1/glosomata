# ADR-015: `speak --out`, guardado acotado del WAV sintetizado

Estado: **PROPUESTO** — pendiente de revisión de otra familia de modelos y
del «aceptado» del supervisor antes de integrar. Sin push ni release.

## Autoridad

Orden del Operador transmitida por el supervisor (15 dic 2026,
11:28, reloj del Mac; registrada en
`~/.local/share/synergos/ordenes-transmitidas.md`), literal:
«adelante autotizado  pedir al proyecto de voz una función para guardar el
audio en archivo». Alcance: sólo esta función. No cubre versiones, tags,
releases ni push.

## Contexto

El Operador va a producir videos tutoriales con la voz `phonon-rebeca` y
necesita el audio de cada frase como archivo para montarlo con ffmpeg.
Hasta hoy `speak` sintetiza a un WAV temporal, lo reproduce con afplay y lo
borra; la regla de `AGENTS.md` («Persistir audio, texto o transcripciones
más allá del proceso» está prohibido) impedía guardarlo.

## Decisión (enmienda acotada)

Se permite persistir el WAV **sólo** mediante
`speak ... --out <ruta-abs.wav> [--force] [--play]`, por la CLI. Todo lo
demás sigue prohibido: texto y transcripciones no se persisten; ningún log
recibe texto ni audio; MCP **no** expone `--out` (`speakMcp` descarta
cualquier `out`; sólo `speakOp` construye la salida).

Reglas de la función:

1. **Ruta validada antes de sintetizar** (fail-closed, `usage` con
   `causa` cerrada en stderr): absoluta y normalizada (sin `..`),
   extensión `.wav`; carpeta contenedora ya existente (no se crea), real
   (`realpath` igual a la ruta: ningún componente es enlace simbólico —
   en macOS usar `/private/var`, no `/var`), propiedad del usuario y sin
   escritura de grupo/otros; el archivo no es enlace simbólico.
   Causas: `out_invalida`, `out_carpeta_ausente`, `out_enlace_simbolico`,
   `out_carpeta_insegura`, `out_existe`. La «carpeta explícita» es el
   directorio de la ruta absoluta: nunca se resuelve contra el cwd.
2. **Sin sobrescribir** sin `--force`: creación con `O_EXCL` (`wx`), que
   no sigue enlaces. Con `--force`: temporal hermano `0600` y `rename`
   atómico, repitiendo la comprobación de enlace.
3. **Permisos `0600`.**
4. **Sin reproducir** por defecto; `--play` reproduce además.
   `--force` y `--play` sin `--out`, y `--out` repetido → `usage`.
5. **Salida JSON**: `engine, saved, played, truncated, path, bytes,
   sample_rate, audio_ms, sha256, duration_ms`. Sin `echo` del texto
   (no se devuelve en modo sólo-guardar).
6. **Motores**: piper, kokoro, phonon_ollama y lfm3 (sintetizan a WAV
   PCM 16-bit). `say` reproduce directo y devuelve `not_supported`.
7. **WAV íntegro**: se valida la cabecera; si declara más datos de los
   recibidos (streaming de Ollama, `0xffffffff`) se corrigen los tamaños
   RIFF/data sin tocar las muestras. Un stop o un fallo no dejan archivo.
8. El WAV temporal sigue borrándose siempre; el archivo final es una
   copia nueva, no el temporal.

## Consecuencias

- La responsabilidad del archivo guardado pasa a quien lo pidió: glosomata
  no lo borra, no lo indexa ni lo registra.
- `AGENTS.md` sigue diciendo «Persistir audio… prohibido»: su línea debe
  ajustarse a «salvo `speak --out` (ADR-015)». Esa edición la hace el
  Operador o quien él indique; este ADR no toca `AGENTS.md`.
- Pruebas: `tests/speak-out.test.mjs` (texto inventado, sin red, afplay
  interceptado).
