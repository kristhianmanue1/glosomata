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
2. **Publicación atómica.** Siempre se escribe un temporal hermano
   (misma carpeta, `O_EXCL`), se fija `0600` con `fchmod` (inmune a la
   umask) y se cierra. Se revalida la ruta (realpath/lstat) y se publica:
   sin `--force` con `link()`, que falla con `EEXIST` si el destino existe
   (`out_existe`, sólo para `EEXIST`) sin pisar nada; con `--force` con
   `rename`. El temporal se borra siempre, también ante error de
   `close()`. Los demás errores del sistema se traducen a `internal_error`.
3. **`stop`.** Se comprueba la cancelación tras sintetizar y justo antes
   de publicar: si hubo `stop` se descarta el temporal y se devuelve
   `truncated: true`, sin archivo.
4. **Sin reproducir** por defecto; `--play` reproduce además.
   `--force` y `--play` sin `--out`, y `--out` repetido → `usage`.
5. **Salida JSON**: `engine, saved, played, truncated, path, bytes,
   sample_rate, audio_ms, sha256, duration_ms`. Sin `echo` del texto
   (no se devuelve en modo sólo-guardar).
6. **Motores**: piper, kokoro, phonon_ollama y lfm3 (sintetizan a WAV
   PCM 16-bit). `say` reproduce directo y devuelve `not_supported`.
7. **WAV íntegro**: el WAV se reconstruye siempre con tamaños coherentes:
   `data` se alinea al marco (bytes sueltos y chunks posteriores se
   descartan) y se reescriben los tamaños RIFF y `data` (cubre el
   centinela `0xffffffff` del streaming de Ollama y cabeceras
   incoherentes). No se tocan las muestras. Un stop o un fallo no dejan
   archivo.
8. El WAV temporal sigue borrándose siempre; el archivo final es una
   copia nueva, no el temporal.

## Riesgo residual aceptado (TOCTOU) y límites

Node no ofrece operaciones relativas a descriptor de directorio, así que
entre la última revalidación y `link`/`rename` la ruta se vuelve a
resolver. Mitigación: se valida la **cadena completa de ancestros** (cada
componente del `realpath`: dueño = este uid o root y sin escritura de
grupo/otros, salvo un ancestro con bit sticky, como `/private/tmp`; la
carpeta final es estricta) y se **repite justo antes de publicar**; si
falla → `out_carpeta_insegura`. El riesgo residual queda sólo para el
mismo uid (u otro proceso de este usuario, o root), fuera del modelo de
amenazas: el WAV propio, 0600, no concede nada que ese uid no tenga.
`O_EXCL` y `link()` protegen el componente final contra enlaces y
archivos preexistentes. Si el modelo cambia, se reabre con descriptores
(otro lenguaje o addon, con ADR).

**Límite de cancelación de `stop`:** la última consulta ocurre
inmediatamente antes de `link`/`rename`; un `stop` posterior ya no alcanza
a ese WAV.

**Limpieza:** sólo se borra el temporal que esta operación creó. Si tras
`link()` no se puede borrar el temporal, se retira también el destino y
se devuelve `internal_error` (jamás `saved` con dos rutas al audio).
Errores de E/S inesperados (p. ej. `EIO`) son `internal_error`; las
causas de ruta se reservan para `ENOENT`/`ENOTDIR`.

**Enlaces en ancestros:** tras el `realpath`, la cadena se recorre desde
`/` con `lstat` y se rechaza cualquier componente que sea enlace simbólico
(en ambas validaciones).

**Riesgo residual aceptado (ACL de macOS):** no se inspeccionan ACL.
Se acepta porque el Mac es de un solo usuario, la carpeta de salida no
hereda ACL y el WAV es voz sintética de una demo, sin datos personales.
Comprobación manual: `ls -led <carpeta>` y `ls -le <archivo.wav>` (no debe
aparecer ninguna entrada ACL numerada bajo el listado).

**Limpieza:** el borrado de archivos propios se reintenta (3 intentos);
si queda pendiente → `internal_error` explícito, también cuando la
operación terminó en cancelación o en otro error. Un fallo de E/S (`EIO`)
en la validación inicial o en la lectura del WAV es `internal_error`; un
WAV con `data` finito mayor que los bytes recibidos es `tts_failed`
(sólo el centinela `0xffffffff` se acepta como exceso).

**Cabecera:** además de los tamaños RIFF/`data`, se recalculan `byteRate`
y `blockAlign` (canales × 2).

## Consecuencias

- La responsabilidad del archivo guardado pasa a quien lo pidió: glosomata
  no lo borra, no lo indexa ni lo registra.
- `AGENTS.md` sigue diciendo «Persistir audio… prohibido»: su línea debe
  ajustarse a «salvo `speak --out` (ADR-015)». Esa edición la hace el
  Operador o quien él indique; este ADR no toca `AGENTS.md`.
- Pruebas: `tests/speak-out.test.mjs` (texto inventado, sin red, afplay
  interceptado).
