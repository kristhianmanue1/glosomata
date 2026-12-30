# services/stt-turbo — envoltorio HTTP del whisper-server (Dell)

Artefacto de despliegue de **ADR-014 (ACEPTADO)**: envoltorio HTTP fino
delante de un `whisper-server` de whisper.cpp **sin modificar** (proceso
hijo, bound `127.0.0.1`). Expone la forma `POST /v1/chat/completions` +
`input_audio` que tequio ya habla al gateway LFM3: tequio sólo cambia la
URL. Es **código muerto para el núcleo** de glosomata (contrato de
consumo §2.6): la CLI/MCP no lo ejecuta, no lo instala y ningún test del
núcleo lo importa.

- Node ≥ 20, ESM, **cero dependencias npm** (sólo stdlib).
- Privacidad: nada de audio ni transcripción en disco (decodificación en
  memoria); logs a stderr con SOLO ids, códigos y duraciones; errores con
  código y mensaje estático, sin echo.
- **Hijo caído = baja del envoltorio**: el proceso sale con
  exit ≠ 0 y `Restart=on-failure` de systemd recupera la unidad
  completa; sin esto el 503 sería permanente. `envoltorio_baja` lleva
  la causa: `spawn_error` (el binario no arranca), `hijo_exit` (murió)
  o `no_escucha` (sigue vivo pero no responde a los 120 s de lanzarlo,
  tope fijo; se mata). El apagado propio (SIGTERM/SIGINT) sale con 0.
  Límite conocido: un hijo que se cuelga DESPUÉS de `hijo_listo` deja
  `/healthz` en 503, pero no baja el envoltorio.

## Variables de entorno

| Variable | Default | Qué controla |
|---|---|---|
| `STT_TURBO_PORT` | `8093` | puerto público del envoltorio (8091/8092 son de la familia LFM3, ADR-011) |
| `STT_TURBO_BIND` | `127.0.0.1` | dirección de escucha. **Sólo** loopback o la IP de tailnet; `0.0.0.0` aborta el arranque (fail-closed) |
| `STT_TURBO_PROJECT_ID` | `tequio` | valor esperado de `X-Project-ID` |
| `STT_TURBO_TOKENS` | — | ruta del archivo de tokens (0600, fuera de Git) |
| `STT_TURBO_LANG` | `es` | idioma FIJO enviado al hijo; nada del cuerpo lo cambia |
| `STT_TURBO_WHISPER_BIN` | — | binario `whisper-server` del build del lock |
| `STT_TURBO_MODEL` | — | ruta del espejo local `ggml-large-v3-turbo-q8_0.bin` |
| `STT_TURBO_MODEL_SHA256` | — | si se fija, el arranque verifica el sha256 del espejo y aborta si no coincide (fail-closed). Valor real en `build.lock.json`: `317eb69c…59a1`, con origen en los metadatos LFS de Hugging Face (no el README de whisper.cpp) |
| `STT_TURBO_INTERNAL_PORT` | aleatorio | puerto loopback del hijo |
| `STT_TURBO_QUEUE` | `4` | tope de peticiones EN ESPERA (+1 en inferencia); desborde → 503 |
| `STT_TURBO_LOCK` | `auto` | `none` desactiva el cerrojo (SOLO desarrollo) |
| `STT_TURBO_LOCK_SLEEP_S` | `300` | tope del `sleep` del tenedor del cerrojo (≥ `STT_TURBO_INFERENCIA_MS` para no perder el cerrojo con la inferencia en curso) |
| `STT_TURBO_INFERENCIA_MS` | `180000` | timeout de una inferencia contra el hijo |
| `XDG_RUNTIME_DIR` | — | origen de la ruta del cerrojo `$XDG_RUNTIME_DIR/stt-turbo-gpu.lock` |

## Archivo de tokens y rotación sin hueco (§7b)

Archivo de texto, **una línea por token**, perms 0600 (perms más
abiertos => lista vacía => todo 401, fail-closed). La primera línea
es la vigente y las siguientes quedan «en gracia» — la gracia es
cualquiera de las líneas, sea cual sea su formato.

Cada línea admite, **independientemente de las demás**, dos formatos:

- el **token en claro**, o
- su **sha256 en hex minúscula** (exactamente 64 caracteres
  `[a-f0-9]`):

  ```sh
  printf %s 'el-token-secreto' | sha256sum      # Linux
  printf %s 'el-token-secreto' | shasum -a 256  # macOS
  ```

  El hash es del token **sin salto de línea** (`printf %s`, nunca
  `echo`, que añade `\n`). Un hash en MAYÚSCULAS no casa con el
  formato: la línea pasaría por token CLARO — no autentica al token
  real, y presentar la propia cadena en mayúsculas SÍ autenticaría
  (una línea clara como otra). Si el hash te sale en mayúsculas,
  pásalo a minúsculas antes de escribirlo.

La clasificación es por regex, por línea: 64 hex minúsculos = hash;
cualquier otra cosa = token claro. Los formatos pueden **mezclarse**
en el mismo archivo. **Cruce declarado**: la improbabilidad de que un
token claro cruce sea exactamente 64 hex minúsculos se declara en vez
de ocultarse; si ocurriera, esa línea se trataría como hash y el
token claro de esa línea no autenticaría (se regenera el token y
listo).

**Orden de despliegue**: las líneas hash exigen el `servidor.mjs` de
este commit — el despliegue registrado en `build.lock.json`
(`0901b76`) NO las entiende: allí una línea hash cuenta como token
claro y el PROPIO hash autenticaría. Despliega el envoltorio nuevo
antes de escribir el primer hash; hasta entonces, rota en claro.

La autenticación compara el `Bearer` presentado en **tiempo constante
contra TODAS las líneas**: las claras tal cual; las de hash vía
`sha256(bearer)` contra la línea (calculado una vez por petición,
sólo si hay líneas hash). Presentar el propio hash como Bearer **no**
autentica. `X-Project-ID` viaja en claro y se compara igual: no es
secreto.

Las líneas hash no convierten un token débil en fuerte: si el archivo
se filtra, son atacables offline por fuerza bruta (como
`/etc/shadow`). Genera los tokens con CSPRNG (exigencia de ADR-014)
y entropía alta — 128 bits o más.

Un archivo ausente, ilegible o con perms abiertos **no bloquea el
arranque** ni tumba el servicio: la lista queda vacía y toda petición
cae en **401 recuperable** — el archivo puede aparecer (o corregir
perms) después y la siguiente petición ya lo carga. El envoltorio
recarga el archivo cuando cambia mtime+tamaño+inodo+MODO, **sin
reinicio** (una línea es una línea: la línea 5 del archivo sigue
siendo la línea 5, sin re-interpretar el contenido).

Rotación en 3 pasos (Malintzin), con cualquier mezcla de formatos:

1. Añade el nuevo arriba sin retirar el viejo (ejemplo con el nuevo
   en hash y el viejo en claro):
   `printf 'HASH64-DEL-NUEVO\nviejo-claro\n' > tokens.new && chmod 600 tokens.new && mv tokens.new tokens`
2. Tequio cambia su configuración al nuevo cuando quiera (ambos valen).
3. Retira el viejo: `printf 'HASH64-DEL-NUEVO\n' > tokens.new && chmod 600 tokens.new && mv tokens.new tokens`

Ningún request cae en el intercambio.

## Cerrojo GPU (protocolo de Malintzin, aceptado §8.4)

Por TRAMO de inferencia el envoltorio toma
`$XDG_RUNTIME_DIR/stt-turbo-gpu.lock` **COMPARTIDO y SIN ESPERA**
(`flock -s -n`); la diarización lo toma EXCLUSIVO (espera ≤120 s, sin
lograrlo sale 75). Implementación zero-dep: un proceso
`flock -s -n <ruta> sleep <tope>` (en grupo propio) retiene el fd;
**liberar es matar al grupo entero** — `flock` sin `-F` hace fork y el
`sleep` hereda el fd del cerrojo, así que matar sólo al padre no
libera nada.

- No obtenido → `503` con `Retry-After: 2` (nunca espera, nunca
  degradación silenciosa).
- Host sin `flock`(1) (macOS) o sin `XDG_RUNTIME_DIR` → **fail-closed
  503** (`cerrojo_no_disponible`), salvo `STT_TURBO_LOCK=none`
  explícito de desarrollo.
- Residual declarado: la adquisición se infiere de que el tenedor
  sigue vivo tras una gracia de 150 ms; un `flock -n` que tarde más en
  FALLAR se leería como adquirido. El `sleep` del tenedor nunca expira
  antes que el timeout de inferencia (piso atado en código).
- Regla operativa: la diarización de una pasada se programa cuando NO
  hay reunión en vivo; durante su exclusividad el STT responde 503 y
  tequio decide.

## Interfaz

- `POST /v1/chat/completions` — headers `Authorization: Bearer <token>`
  y `X-Project-ID: <id>`. Cuerpo chat con
  `messages[].content[].input_audio` (`data` base64, `format:"wav"`).
  Todo lo demás del formato chat se ignora (el texto no influye). Se
  toma el PRIMER `input_audio`. Respuesta: subconjunto chat completion
  con `model:"large-v3-turbo-q8_0"` y `usage` stub (whisper-server no
  expone tokens). `stream:true` → 400.
- `GET /healthz` — **sin auth**, `200` cuando el puerto loopback del
  hijo responde, `503` en caso contrario; cuerpo vacío.

## Límites y errores (taxonomía cerrada del artefacto)

| Tope | Valor | Fallo |
|---|---|---|
| cuerpo | 25 MiB | 413 `cuerpo_demasiado_grande` |
| duración del tramo | 120 s | 413 `audio_demasiado_largo` |
| audio | WAV RIFF PCM 16 kHz **mono** s16le, sin conversión; los chunks `data` se SUMAN para la duración (nadie esconde tramo en un segundo chunk) | 415 (ver códigos) |
| cola | 4 en espera | 503 `cola_llena` + `Retry-After` |

Códigos (`{"error":{"code","message"}}`, mensaje estático): el 401 de
credenciales es exactamente `{"error":{"code":"unauthorized"}}` para
ausente/malformada/vencida/revocada/incorrecta/proyecto distinto — 403
no se usa y las credenciales **jamás** producen 5xx. 5xx son fallos
reales: `inferencia_fallida` (502), `hijo_no_disponible` / cola /
cerrojo (503). 4xx de forma: `request_invalido`, `streaming_no_soportado`,
`audio_ausente`, `codec_no_soportado`, `tasa_no_soportada`,
`canales_no_soportados`, `formato_audio_invalido`; rutas:
`ruta_desconocida`, `metodo_no_permitido`.

Esta es la taxonomía **propia del artefacto** (no la del núcleo de
glosomata): `services/` no consume ni extiende la del CLI/MCP.

## Unidad systemd `--user` (Dell)

```ini
# ~/.config/systemd/user/stt-turbo.service
[Unit]
Description=glosomata stt-turbo (envoltorio whisper-server)
After=network-online.target
# Tope de reinicios: con un motor que nunca escucha, cada ciclo dura unos
# 130 s; una ventana de 300 s no lo frenaría. Al llegar al tope la unidad
# queda parada: `systemctl --user reset-failed` y `start` la levantan.
StartLimitIntervalSec=600
StartLimitBurst=3

[Service]
Environment=STT_TURBO_PORT=8093
Environment=STT_TURBO_PROJECT_ID=tequio
Environment=STT_TURBO_TOKENS=%h/.config/stt-turbo/tokens
Environment=STT_TURBO_WHISPER_BIN=%h/.local/bin/whisper-server
Environment=STT_TURBO_MODEL=%h/.local/share/whisper/ggml-large-v3-turbo-q8_0.bin
# sha256 del lock (origen: metadatos LFS de ggerganov/whisper.cpp en
# Hugging Face, commit 5359861c… — el models/README.md de whisper.cpp
# v1.9.5 no publica hash de q8_0)
Environment=STT_TURBO_MODEL_SHA256=317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1
Environment=XDG_RUNTIME_DIR=/run/user/%U
ExecStart=/usr/bin/node /ruta/al/repo/glosomata/services/stt-turbo/servidor.mjs
Restart=on-failure
# Hijo muerto: el envoltorio sale con exit 1 y esta unidad lo reinicia
# (sin reinicio del hijo dentro del proceso).

[Install]
WantedBy=default.target
```

Tailnet: apuntar `STT_TURBO_BIND` a la IP 100.x.y.z de la interfaz
tailscale del Dell y restringir el acceso por ACL de tailscale +
firewall. El binario systemd no abre nada más; jamás `0.0.0.0`.

## Build y modelos

`build.lock.json`: tag+sha de whisper.cpp (**v1.9.5 @
`d1be6fde…`**, tarball de codeload con sha256 propio, sin submódulos,
ggml 0.26.0), flags cmake completos del build, sha256 del binario
construido (build declarado **NO reproducible**: el sha identifica
ESTE build) y del modelo q8_0. Los valores de `dell_linux_cuda` los
fijó Malintzin al construir en dell-g7 (2026-11-24; inventario commit
`646d6d1` de su repo, sobre glosomata `0901b76`) y se copiaron fiel;
el repo no inventa hashes. `mac_metal` queda `"PENDIENTE"`: nadie lo
ha construido aún.

El sha256 de q8_0 (`317eb69c…59a1`) tiene por origen de verdad los
**metadatos LFS** del repo oficial `ggerganov/whisper.cpp` de
Hugging Face (commit `5359861c…`) — **no** el models/README.md de
whisper.cpp v1.9.5, que no publica hash de q8_0 (sólo SHA1 de turbo
y q5_0). Descargas: bajo la autorización en cadena de ADR-014 (quien
despliega descarga; el servicio verifica fail-closed).

## Tests

`tests/stt-turbo.test.mjs` (suite del repo): hijo falso en loopback,
tokens en tmp y capa de cerrojo inyectada. La capa de tokens tiene
suite propia, `tests/stt-turbo-tokens.test.mjs` (claro/hash/mixto,
rotación con formatos, cruce), nacida aparte por el límite de 800
líneas del gate (precedente diar). Los fallos de arranque del hijo
viven en `tests/stt-turbo-arranque.test.mjs`. Sin whisper real, sin Linux, sin
`flock` real — ver «no verificado» en el informe del ejecutor.
