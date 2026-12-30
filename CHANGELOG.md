# Changelog

Formato [Keep a Changelog](https://keepachangelog.com/es-1.1.0/),
versionado [SemVer](https://semver.org/lang/es/). Notas por release
generadas desde commits/PRs reales.

## [Unreleased]

- feat(tts): **Rebeca (`phonon-rebeca`) es la voz predeterminada** de
  `glosomata.json` (enmienda de ADR-010; uso no comercial y con crédito).
  Requiere Ollama abierto. `engine_unavailable` en `speak` trae `ayuda` con
  qué hacer; no hay cambio automático de voz (contrato de consumo v1.11).
- docs(stt-turbo): la unidad de ejemplo se detiene tras 3 arranques en 600 s.

- fix(stt-turbo): **un hijo que no arranca o no escucha baja el
  envoltorio** (exit ≠ 0) para que `Restart=on-failure` actúe; antes
  quedaba activo con `/healthz` en 503. `envoltorio_baja` lleva la causa
  (`spawn_error`, `hijo_exit`, `no_escucha`) y hay una última sonda antes
  de matar al hijo. Un puerto público ocupado ya no deja al hijo
  huérfano. Tests: `tests/stt-turbo-arranque.test.mjs`; la prueba previa
  de muerte del hijo comprobaba un código de salida siempre indefinido.

- feat(diarize): **hints de rango de hablantes `--min-speakers` /
  `--max-speakers`** (enmienda v1.7 del contrato de diarización,
  autorizada por el Operador vía orquestador 2026-11-24; origen:
  tequio fase 3 parte A, casos reales 3-con-2 / 2-de-3 / 15-en-2h).
  Ambos opcionales, a lo sumo una vez cada uno, en cualquier orden
  relativo; validación EN NODE fail-closed (exit 2 `usage`):
  enteros ≥ 1 en decimal estricto (sin signo, decimales, `0` ni
  ceros a la izquierda) y min ≤ max cuando ambos; `num_speakers`
  NO se añade (sólo rango). El argv del subprocess pasa de 6 a 8
  tokens tras el intérprete: `<min> <max>` con centinela `'0'` =
  ausente; el script re-valida el mismo rango por defensa en
  profundidad (exit 2) y pasa `min_speakers=`/`max_speakers=` al
  pipeline (`None` con el centinela). **Semántica honesta**
  (contrato §2/§9.7): el clustering VBx del motor corre AUTOMÁTICO
  — los hints no lo guían —; sólo si el conteo cae fuera del
  rango pyannote re-clusteriza con K-Means forzado a la cota
  violada (constrained assignment desactivado) y recalcula
  centroides: acotación del resultado, no garantía exacta (pyannote
  además acota al número de embeddings); `min_speakers` no
  «encuentra» hablantes que el clustering no separó. Verificado en
  motor real (2 voces `say` de 34.4 s, mps): `--max-speakers 1` →
  `num_speakers: 1` (11.5 s, camino K-Means real), `--min-speakers
  3` → `3` (8.8 s); coseno de huellas min=2,max=2 vs sin hints
  1.000000 (ese rango contiene el conteo automático 2: no
  re-clusteriza); bajo re-clustering real min=3 parte una voz
  (0.980/0.978 contra su original) y max=1 mezcla ambas (0.81/
  0.72) — las huellas siguen emparejables, con la geometría
  cambiada; borde de embeddings insuficientes: 0.93 s de audio con
  `--min-speakers 5` → `num_speakers: 1` entregado sin fallo (el
  motor acota al número de embeddings). Salida, schema/matriz,
  embeddings, dispositivo,
  cuarentena de stdout, stop/truncado y taxonomía SIN cambios
  (usage existente cubre los rechazos). Tests: +14 herméticos en
  `tests/diarize-hints.test.mjs` (suite nueva por el límite de 800
  líneas del gate, precedente diar/stt-turbo: argv con centinela y
  posiciones, usage de duplicados/no enteros/min>max, passthrough
  sin acotar, huellas+hints) y argv de 8 tokens + defensa en
  profundidad anclados en `tests/diarize-op.test.mjs`. Docs:
  contrato de diarización → v1.7 (§2 superficie+validación, §4
  argv 8 tokens, §9.7 límite declarado, §10 exclusión retirada,
  historia); superficie sincronizada en el contrato de consumo y
  en specs-y-contratos; `--help` del CLI actualizado.

- feat(stt-turbo): **lock real del build dell-g7 y origen del sha256
  de q8_0 corregido a Hugging Face** — `build.lock.json` pasa de
  esqueleto `"PENDIENTE"` a los valores que Malintzin construyó en
  dell-g7 (2026-11-24; inventario commit `646d6d1` de su repo, sobre
  glosomata `0901b76`), copiados fiel: whisper.cpp v1.9.5 (commit
  `d1be6fde…`, tarball de codeload —git clonado está bloqueado en el
  host—, sha256 y bytes del archivo, sin submódulos, ggml 0.26.0),
  build `dell_linux_cuda` completo (flags Release/CUDA
  `CMAKE_CUDA_ARCHITECTURES=75`/nvcc de cuda-12.8/estático/sin tests
  SDL2 ni curl, toolkit 12.8 con paquetes exactos, driver mínimo,
  RTX 2060 sm_75 6 GB, gcc 13.3.0, Ubuntu 24.04.5 en WSL2, enlaces
  dinámicos CUDA, whisper-server de 66 898 176 B con sha256 — build
  declarado NO reproducible), modelo large-v3-turbo-q8_0 (874 188 075
  B, sha256 `317eb69c…59a1`, URL de origen), envoltorio (commit,
  sha256 de `servidor.mjs`, node v24.18.0) y licencias confirmadas
  (MIT por LICENSE del repo y por cardData de HF). `mac_metal` queda
  `"PENDIENTE"` (nadie lo ha construido). **Corrección de documento**:
  ADR-014, README del servicio y changelog decían que el sha del
  modelo se verificaba «contra el manifiesto oficial de whisper.cpp» —
  el models/README.md de v1.9.5 NO publica hash de q8_0 (sólo SHA1 de
  turbo y q5_0): el origen de verdad es el repo oficial
  `ggerganov/whisper.cpp` en Hugging Face (commit `5359861c…`,
  metadatos LFS). Corregido en ADR-014 («Autoridad y su alcance»,
  «Origen de los sha256 esperados», §8 y «Requisitos de seguridad…
  lock»), README (`STT_TURBO_MODEL_SHA256`, unidad systemd, «Build y
  modelos») y clave `origen_sha256` del lock.

- feat(stt-turbo): **tokens por línea en claro O su sha256** — cada
  línea del archivo de tokens admite, INDEPENDIENTE por línea, dos
  formatos: el token en claro o su sha256 en hex minúscula
  (exactamente 64 caracteres `[a-f0-9]`); clasificación por regex y
  formatos MEZCLABLES en el mismo archivo (propuesta de Malintzin
  como en el gateway LFM3; implementación decidida por el capitán).
  Autenticación en tiempo constante: el Bearer presentado se compara
  contra TODAS las líneas claras tal cual y contra las de hash vía
  `sha256(bearer)` (calculado UNA vez por petición, sólo si hay
  líneas hash; cero deps, `crypto.createHash`). `X-Project-ID` sigue
  en claro (no es secreto); rotación sin hueco y «vigente+gracia»
  aplican igual — la gracia es cualquiera de las líneas, sea cual sea
  su formato; recarga por mtime+tamaño+inodo+MODO sin cambios; archivo
  ausente/ilegible/perms abiertos => lista vacía => 401 recuperable
  SIN bloquear el arranque (igual que hoy). README declara los
  bordes: cruce improbable (token claro de exactamente 64 hex se
  trata como hash), hash en MAYÚSCULAS pasa por token claro (y la
  propia cadena autenticaría: pásalo a minúsculas), líneas hash
  atacables offline si el archivo se filtra (tokens CSPRNG ≥128
  bits) y ORDEN de despliegue — el envoltorio registrado en el lock
  (`0901b76`) NO entiende hashes: desplegar el `servidor.mjs` nuevo
  antes de rotar con hash (hallazgo H1 de la ronda adversarial).
  Tests: +5 herméticos en `tests/stt-turbo-tokens.test.mjs` (suite
  nueva por el límite de 800 líneas del gate, precedente diar):
  línea hash autentica al token y JAMÁS al propio hash presentado
  (401 byte-exacto y sin inferencia consumida), mixto claro+hash en
  el mismo archivo, rotación claro→mixto→hash sin hueco, cruce
  pineado (64-hex claro clasifica hash; sha en MAYÚSCULAS clasifica
  claro y la propia cadena autentica) y perms 0644→0600→0644 con
  formato hash.

- feat: **artefacto `services/stt-turbo/` (ADR-014 ACEPTADO)** —
  envoltorio HTTP fino (Node ≥20, ESM, cero deps) del whisper-server de
  whisper.cpp SIN modificar (hijo en 127.0.0.1, puerto interno
  aleatorio/config; despliegue de Malintzin en el Dell; MUERTO para el
  núcleo, enmienda §2.6 del contrato de consumo v1.9): `POST
  /v1/chat/completions` forma A (`input_audio`; todo lo demás del
  formato chat se ignora, `model` libre, respuesta subconjunto chat
  completion con `large-v3-turbo-q8_0`); 401 determinista para TODA
  falla de credencial (Bearer + X-Project-ID contra lista de tokens
  0600 una por línea, comparación en tiempo constante contra TODAS,
  recarga por mtime sin reinicio — rotación sin hueco en 3 pasos; 403
  sin uso); WAV PCM 16 kHz mono ≤120 s sin conversión (413/415 con
  código), cuerpo ≤25 MiB, `stream:true` → 400; `GET /healthz` sin
  auth (200/503, cuerpo vacío); cerrojo GPU de Malintzin §8.4
  COMPARTIDO y SIN ESPERA por tramo (`flock -s -n` con tenedor
  `sleep`, liberar matándolo; no obtenido → 503 + `Retry-After: 2`;
  fail-closed sin flock/XDG salvo `STT_TURBO_LOCK=none` de desarrollo);
  concurrencia 1 con cola acotada (default 4 en espera, desborde 503);
  idioma `STT_TURBO_LANG` fijo al hijo; muerte del hijo → el
  envoltorio baja con exit ≠ 0 y systemd reinicia la unidad
  (corrección r1: antes quedaba 503 permanente); sha256 del modelo
  opcional en arranque
  (fail-closed); logs stderr con ids/códigos/duraciones JAMÁS
  contenido; taxonomía de errores propia del artefacto (README).
  README de despliegue Dell (variables, unidad systemd `--user`,
  tailnet, rotación, cerrojo, límites) + `build.lock.json` ESQUELETO
  (tag/sha de whisper.cpp, flags `GGML_CUDA`/
  `CMAKE_CUDA_ARCHITECTURES=75`, SOLO modelo q8_0 — valores
  `"PENDIENTE"` honestos de fijar por Malintzin, sin hashes
  inventados). Ronda adversarial (subagente, 2 rondas, veredicto
  proceed) absorbida en el mismo commit: respuesta cortada a mitad de
  cuerpo del hijo ya no cuelga la cola de inferencia (B1), liberación
  del cerrojo mata al GRUPO del tenedor `flock` (sin `-F` forkea y el
  `sleep` hereda el fd: matar sólo al padre no liberaba, H1), los
  chunks `data` múltiples se SUMAN contra el bypass del tope de 120 s
  (M1), `fmt` duplicado fail-closed, recarga de tokens por
  mtime+tamaño+inodo, exit del hijo retira la base interna (sin
  suplantación por re-bind del puerto efímero). Tests: +20 herméticos
  (hijo falso en loopback, tokens en tmp, cerrojo inyectado; forma A
  exacta, idioma fijo, 401×7, rotación con gracia, healthz 200/503,
  hijo muerto 503, hijo colgado 502, hijo traidor sin envenenar la
  cola, 413×2, 415×7 (incluye dos-chunks-data y dos-fmt), stream 400
  booleano y string, cerrojo ocupado con Retry-After, fail-closed del
  cerrojo, concurrencia 1 con maxActivos=1, desborde de cola, rutas,
  y subproceso real con stderr AFIRMANDO sin transcripción ni token y
  stdout vacío — marcadores reales — más sha del modelo
  verificado/rechazado).
  Corrección r1 (revisión independiente, fix-and-retry @a61525d, commit
  aparte en la misma rama): H1 — la muerte del hijo tumba el
  envoltorio (exit ≠ 0, drenaje ≤2 s) para que systemd lo recupere;
  M1 — el MODO del archivo de tokens entra en la clave de caché (un
  `chmod` tardío 0644↔0600 siempre re-evalúa); M2 — peticiones
  abortadas por el cliente se descartan ANTES de adquirir el cerrojo
  (aborto detectado con `res close` + `writableEnded` false: `req
  close` dispara también en clientes sanos). Tests: +3 (baja real por
  hijo muerto con subproceso, perms tardíos con chmod sin reescritura,
  3 abortados → 0 inferencias).

- docs: **ADR-014 (PROPUESTA): motor STT Whisper large-v3-turbo
  residente para tequio** (fase 2 de la orden del orquestador
  2026-11-23) — artefacto de despliegue `services/stt-turbo/`
  (Malintzin lo despliega en el Dell: systemd --user, tailnet,
  token) con cláusula de alcance explícita frente a ADR-008/§2.6
  (el NÚCLEO sigue sin HTTP; alternativa de repo aparte a decisión
  del Operador; adaptador STT de flota diferido con ADR propio);
  motor residente con espejo sha256 contra el origen oficial
  (fail-closed; origen de verdad corregido más arriba: metadatos LFS
  de Hugging Face, no el README de whisper.cpp); builds CUDA/Metal
  con manifiesto-lock json
  (tag+sha de whisper.cpp, `CMAKE_CUDA_ARCHITECTURES=75`, sha del
  binario, licencias); requisitos de SEGURIDAD del servicio (bind,
  token, no persistencia, logs sin contenido, topes de cuerpo,
  concurrencia 1, VRAM fail-closed); antialucinación medida con
  umbral; medición sintética del Dell. **Descarga: acotación del
  ORQUESTADOR (turbo ggml q5_0/q8_0 oficial + sha256) PENDIENTE de
  confirmación del Operador** — el literal del Operador decidió el
  motor; build-deps = consulta previa. Interfaz HTTP PENDIENTE de
  acuerdo con tequio-capitan-opus vía orquestador: propuesta A
  (misma forma `chat/completions`+`input_audio`: tequio sólo cambia
  URL; recomendada) vs B (`/v1/audio/transcriptions`). LFM3 sigue
  en glosomata (TTS, ADR-011 intacto). El cambio del contrato
  `diarize` (min/max_speakers con códigos existentes + guía del
  tope de pared SIN tocar el default 7200) va en rama propia con
  ejecutor y revisión.

- docs: **lock del despliegue Linux+CUDA de la diarización** (petición
  del Operador 2026-11-21 vía tequio/Malintzin; R-1 del inventario del
  Dell — `malintzin-release` se niega a desplegar sin él) — nuevo
  `requirements/diar-linux-cuda.lock`: 113 ruedas manylinux x86_64
  (cp312/abi3/py3-none, cada una con sus hashes sha256; instala con
  `pip install --require-hashes -r`), adaptado del borrador de
  Malintzin del 2026-11-21 (generado con uv desde las versiones
  EXACTAS del `.venv-diar` del Mac; `pyannote-audio==4.0.7` idéntico:
  paridad con el host de la equivalencia verificada). Es un lock
  PYTHON de despliegue, NO una dependencia del paquete: cero deps npm
  se mantiene. Análisis CUDA por documentación (fuentes NVIDIA en la
  docs): la pila CUDA 13.2 de `torch==2.15.0` exige driver >= 580 y el
  del Dell (621.x, UMD 13.5) cumple con holgura; Turing (RTX 2060,
  sm_75) sigue soportado en CUDA 13; la vuelta a CUDA 12.x que pedía
  la petición no es necesaria (driver retrocompatible). Verificados de
  forma automatizada: 113/113 paquetes con hash y los 113 sha256 del
  inventario presentes en su bloque. `pyannoteai-sdk==0.4.0`
  (dependencia obligatoria de pyannote-audio 4.x) queda: NO se usa en
  inferencia — pipeline 100% local con `HF_HUB_OFFLINE=1`
  (verificado en `src/diar/diarize_pyannote.py`, que no importa el
  sdk). Docs: `docs/diarize-dispositivo-gpu.md` gana «Lock del
  despliegue» (comando + análisis CUDA con fuentes). Sin cambios de
  código, contrato ni tests.

- feat: **dispositivo de cómputo de la diarización (`cpu|cuda|mps`)**
  (contrato v1.6; petición del Operador 2026-11-21 vía tequio/
  Malintzin, «la diarizacion es donde mas se consume […] adelante con
  recomendaciones») — clave opcional `engines.diar.device` en la
  matriz (schema enum; **default `cpu`**: sin la clave nada cambia),
  7º token del argv del script; si el pedido no está disponible el
  motor VUELVE a CPU sin caerse y la respuesta gana el campo ADITIVO
  `device` con el EFECTIVO (el aviso de la vuelta atrás es ese campo:
  el stderr del subprocess se drena por política). Sin CUDA/MPS el
  sistema sigue operativo. Verificado con motor real (audio
  sintético): turnos IDÉNTICOS cpu↔mps, coseno de huellas 1.000000,
  camino de fallback cuda→cpu observado (`device:"cpu"`); en audio
  de 29 s: mps 8,3 s vs cpu 20,0 s (2,4×) — en corto no se media
  (observaciones, no cotas). Hallazgo B1 de la ronda r3 corregido:
  el clustering VBx emite warnings por la vía del stdout (print de
  Python en vbx.py, observado en mps) y corrompía el JSON — el
  script pone fd 1→fd 2 en CUARENTENA durante carga+inferencia con
  fflush de libc DENTRO (H1 r4: cubre búferes C) y emite el JSON por
  el fd original: protocolo stdout limpio para prints y salida
  nativa con búfer (van al stderr que glosomata drena). Residual
  declarado (H3 r4): la cuarentena vive en el script Python y sólo
  se ejercita con el motor real (verificada en r4 con el warning
  provocado).
  Docs: `docs/diarize-dispositivo-gpu.md` (guía CUDA para el Dell
  RTX 2060
  con venv por release y `--require-hashes`), contrato §2/§4/§6/
  historia v1.6, consumo §3. Tests: +5 herméticos (44 en los dos
  archivos de diarización — `tests/diar.test.mjs` se divide en
  D1/probe y `tests/diarize-op.test.mjs` operación CLI por el límite
  de 800 líneas del gate; ronda r1 del revisor restauró 9 tests de
  D1 que la división había perdido). Huellas sin cambios; sin datos
  reales en tests.

- fix: **stdout truncado por `process.exit` en tuberías (CLI entera)**
  (defecto visto con `diarize --embeddings` sobre un tramo de 1 800 s:
  73 728 B truncados por tubería con JSON inválido; 89 625 B válidos
  a archivo — reporte del capitán de tequio): `src/cli.mjs` llamaba
  `process.exit()` desde el `then`, cortando el volcado asíncrono de
  stdout a los ~64 KiB del búfer de la tubería. Arreglo: `exitCode` +
  terminación natural del proceso (el bucle drena stdout/stderr);
  aplicado a los DOS caminos (éxito y error); el contrato de códigos
  de salida (0/1/2) no cambia. Test de regresión: JSON VÁLIDO > 1 MB
  (20000 turnos, ~1.8 MB) por tubería llega completo con exit 0 —
  antes del fix se cortaba a 65 536 B exactos (reproducido). Nota:
  las salidas del MCP (stdio del servidor) no usan este camino y no
  cambian.

- feat: **huellas de voz opcionales por hablante en `diarize`**
  (enmienda ADR-012 2026-11-17; autorización literal del Operador vía
  orquestador devherdr-expert; contrato de diarización v1.5) —
  `diarize --file <ruta> --embeddings` añade a la respuesta
  `speakers` (UNA huella por etiqueta CANÓNICA:
  `{embedding: [floats], dim: 256}`, el CENTROIDE por hablante que el
  propio pipeline ya calcula al clusterizar — WeSpeaker 256-d del
  subfolder `embedding` de community-1: SIN modelos ni cómputo
  nuevos, coste extra ≈ serialización) y `embedding_model`
  (`speaker-diarization-community-1#embedding`); emparejamiento
  recomendado por coseno entre huellas del mismo modelo. ADITIVO y
  OPCIONAL: sin el flag la salida es idéntica byte a byte (test que
  lo pinea); superficie estricta (flag a lo sumo una vez, antes o
  después de `--file`); modo de huellas como 6º token del argv del
  script (`0|1`, rechazando otros valores con exit 2);
  fail-closed ante incoherencias motor↔huellas (cobertura exacta,
  números finitos, `dim` homogénea → `inferencia_fallida`); silencio
  → `speakers: {}`. PRIVACIDAD: la huella es un DATO BIOMÉTRICO —
  sólo stdout al consumidor, JAMÁS disco/temporales/logs/stderr/
  respuestas de error/MCP-log (contrato §8); custodia y marco legal
  del consumidor (§11). Sin tool/parámetro MCP (diarize sigue
  CLI-only). Verificado end-to-end con el motor real (audio
  sintético de dos voces: 2 huellas de dim 256, forma idéntica sin
  flag, nada en stderr). Tests: +6 herméticos (38 en
  tests/diar.test.mjs). Docs en el mismo commit: enmienda ADR-012,
  contrato v1.5 (§2/§4/§8/§9/§10/§11/historia), spec §CLI, contrato
  de consumo §3, USO del CLI.

- docs(contrato): **el contrato de consumo para agentes pasa a
  NORMATIVO** (v1.8, issue #54 punto 4) tras ronda adversarial `proceed`:
  causa `auth_ausente` en `doctor`, la línea de error de stderr como
  contrato, exit 143 por SIGTERM y el loopback de LFM3 en la cláusula de
  privacidad y en `SECURITY.md`.
- fix(stt): **`listen --device` sin valor responde `usage`**; antes
  usaba en silencio la preferencia o el micrófono por defecto (`:0`),
  justo lo que la selección por nombre existe para impedir (`--device
  $MIC` con la variable vacía).
- feat(config): **`config validate` y `doctor` diagnostican el VAD** — un
  VAD declarado y roto (parcial, ausente o un directorio) tumba el
  veredicto; `listen` sigue cayendo al detector RMS.
- feat(stt): **fin de turno por voz humana con Silero VAD** (opcional,
  `engines.stt.vad_bin`/`vad_model`): con música fuerte de fondo,
  `listen` corta al callar el Operador (antes llegaba al tope).
- feat(stt): **tono de turno y pausa de 1.5 s en `listen`** — un tono
  avisa que el micrófono se abre (`GLOSOMATA_TONO`), y la pausa para
  pensar sube de 1 s a 1.5 s, porque 1 s cortaba al Operador en vivo.
  El piso de ruido pasa a ser el percentil 10 de todo lo escuchado: con
  el tono, el Operador hablaba en la calibración y `listen` nunca
  cortaba (en vivo: 33 s → 9 s).
- feat(stt): **`listen` cierra el micrófono al terminar de hablar** —
  1 s de silencio tras voz corta la captura; `--timeout` queda como
  tope. Turno medido en vivo: 32 s → 7 s con `--timeout 30`.
- docs: **ADR-012, nota de delegación (O-6)** — registra la decisión
  del Operador (chat, 2026-11-13 ~04:55 CDMX: «ok se queda asi para
  descarga de modelos : Delegación acotada a esa descarga
  (recomendada). El repo sigue diciendo claramente que instalar y
  descargar es decisión tuya. Si mañana hace falta otro modelo, te
  pido permiso.») sobre la frase previa «listo ejedutado para estos
  comando realizalos tu en adelante […]» (2026-11-12 ~21:58): el
  espejado de los pesos de speaker-diarization-community-1 fue
  ejecutado por el PROPIO OPERADOR (2026-11-12 ~22:05) y los pasos
  reservados de este tipo quedan delegados al coordinador con
  alcance ACOTADO a ese espejado; `.venv-diar` y `git-lfs` quedan
  registrados como hechos bajo la autorización de D3; `AGENTS.md`
  §Prohibido SIGUE VIGENTE (toda otra descarga/instalación exige
  permiso del Operador, una por una); el token HF fue retirado del
  disco (2026-11-13). La decisión del ADR no se enmienda. Se actualiza
  además la REFERENCIA de estado del encabezado (el contrato asociado
  es NORMATIVO desde 2026-11-13, historia v1.4) — referencia, no
  decisión. `AGENTS.md` intacto.

- docs: **contrato de diarización v1 NORMATIVO** (O-7) — aceptación
  explícita del Operador («adelante con trodas las recomendaciones»,
  2026-11-13 ~04:40 CDMX; recomendación O-7 del informe del revisor
  Fable) tras el ensayo vivo §9.4 (historia v1.3) y la ronda
  adversarial `proceed` anclada a `afc37f5` (PR #47, ya en `main`).
  El estado pasa de PROPUESTA a normativo SIN cambios de conducta:
  historia v1.4 y este CHANGELOG; el hallazgo MED de frontera (WAV
  truncado con cabecera válida → `inferencia_fallida`) queda
  ABIERTO con seguimiento en el issue #43. Además, conforme al canon
  del contrato §6 (rutas convencionales viven en la matriz versionada;
  las personales en matriz externa — precedente whisper/piper),
  `engines.diar` queda DECLARADO en `glosomata.json` del repo con las
  rutas convencionales (.venv-diar, script del repo, espejo bajo
  .local-models): cierra I-4 del informe Fable — sin matriz
  persistente, tequio no podía consumir la capacidad. `doctor`/
  `config validate` contra esta matriz quedan en verde en este host
  (espejo del Operador presente); en hosts sin artefactos el gate de
  D1 tumba el exit con la causa cerrada del primero que falte
  (`python_ausente`/`script_ausente`/`pesos_ausentes` — fail-closed
  declarado).

- docs: **ensayo vivo D3 ejecutado (ADR-012, contrato de diarización
  v1.3)** — guion §9.4 completo con autorización expresa del
  Operador y espejo descargado por él: turnos plausibles sobre audio
  sintético de dos voces locales alternadas (2 pseudónimos,
  alternancia exacta, sin solapes; 12.8 s), `audio_ilegible`
  (corrupto sin header), truncado por `stop` cross-process en vuelo
  (`{"turns":null,"truncated":true}` con stderr vacío),
  `audio_demasiado_largo` (rechazo temprano sin cargar pipeline),
  **H-3 del issue #43 confirmado** (silencio → `turns: []`,
  `num_speakers: 0`) y la nota de spawn-error evidenciada (EACCES
  tras probe → `inferencia_fallida`). `doctor` y `config validate`
  en verde contra el espejo real con matriz externa (sha256 de los
  10 archivos en el informe). **Hallazgo de frontera abierto**: WAV
  truncado con header RIFF válido pasa la sonda de duración y
  clasifica `inferencia_fallida`, no `audio_ilegible` — propuesta de
  enmienda §3.1/§9.4 en el informe, sin integrar. Historia del
  contrato v1.3 en este commit; el estado del contrato SIGUE en
  PROPUESTA (normativo exige decisión del Operador); ADR-012 sin
  enmendar. Latencias observadas (carga ~12.7 s; ≈0.76× tiempo real
  en M2 CPU): observaciones, no cotas. Grabaciones reales de tequio
  no usadas (pendiente decisión O-4). Informe:
  `~/www/aria/informe-diarize-d3-tramo2-2026-11-12.md`; registro en
  el issue #43.

- feat: **D2 de diarización (ADR-012): comando `diarize`, script
  Python y alta de `diar_failed`** — `diarize --file <ruta-audio>`
  (superficie ESTRICTA: sólo `--file`; cualquier extra → `usage`),
  fuera del canal (sin `canal.lock`), devuelve turnos en modo
  EXCLUSIVO canónicos (orden temporal; etiquetas opacas por primera
  aparición `SPEAKER_NN` — las crudas del motor jamás salen;
  fail-closed ante solapes o formas inválidas →
  `inferencia_fallida`), `num_speakers`, `mode:"exclusive"` y
  `duration_ms`. Truncado por stop/señal: exit 1 por stdout
  `{turns:null, truncated:true}` con stderr vacío (espejo de speak).
  Alta de `diar_failed` en la taxonomía (error-codes, contrato de
  consumo §2.1) con causas cerradas (§3.1 del contrato de
  diarización). Script `src/diar/diarize_pyannote.py` con exit codes
  0/3/4/2 (ok/audio_ilegible/audio_demasiado_largo/mal uso — incluido
  REHUSAR correr sin telemetría OFF) y sonda de duración previa.
  Entorno del subprocess fijado y verificado por test:
  `PYANNOTE_METRICS_ENABLED=0` (telemetría OFF sin heredar el
  ambiente del padre) y `HF_HUB_OFFLINE=1`. H-1 del issue #43
  resuelto: el tope configurable `diar_max_duration_s` viaja al
  script como 5º token de argv. H-2 resuelto: `diarize` se registra
  como esperador (socket en `espera/`, mecanismo de
  `speak --text-stdin`) para que `glosomata stop` de OTRO proceso la
  alcance sin tomar el lock (test de proceso real). `diar_max_wall_s`
  EVALUADO (SIGKILL al grupo → `timeout_inferencia`). Stdout del
  subprocess acotado a 16 MiB. Docs en el mismo commit: spec §CLI
  (operación diarize), contrato de consumo §2.1/§3/§7.1 (forma
  `diar:null` — LOW del issue #43)/historia v1.5, contrato de
  diarización §3.1/§4/§5/§6/historia v1.2. Tests: +14 herméticos con
  falso python que registra argv/env (32 en tests/diar.test.mjs, ronda
  r1 incluida: frontera Node↔script con python3 del sistema, turno
  sub-milisegundo y tope de stdout);
  `get_config` pineado limpio con matriz diar (LOW del issue #43).
  El venv `.venv-diar`, el espejo de pesos y el ensayo vivo D3 quedan
  pendientes de decisión y autorización expresa del Operador;
  conducta física del motor = `inconclusive` hasta entonces.

- feat: **D1 de diarización (ADR-012): schema, alta de `engines.diar`
  y wiring de doctor/config** — el schema formal abre `engines.diar`
  {python, script, pipeline} (las TRES requeridas si se declara:
  python del venv SEPARADO, script del repo, pipeline = espejo local
  con `config.yaml` como firma estructural) y los constraints
  evaluables `diar_max_duration_s` (60–86400, default 14400) y
  `diar_max_wall_s` (60–86400, default 7200). `src/diar.mjs` añade el
  probe ESTRUCTURAL `diagnosticoDiar` (causas cerradas
  `python_ausente | script_ausente | pesos_ausentes |
  probe_fallido`; jamás ejecuta nada); `config validate`/`config set`
  lo sondean: diar DECLARADO debe pasar (regla phonon_ollama/lfm3,
  veredicto `diar: {declarado, available, causa?}`); `doctor` gana la
  sección opcional `diar` con gate — declarado-but-roto tumba el
  exit, no declarado no afecta a las matrices existentes (tests de
  regresión). `get_config` de MCP sin exposición: diarización es
  CLI-only v1. Sin comando `diarize` todavía (D2, con el alta de
  `diar_failed`); H-1/H-2 del issue #43 quedan para D2. Spec §matriz,
  contrato de consumo §7.1 + historia v1.4 y
  contrato-diarizacion-v1 §6/§7/historia en el mismo commit.

- docs: **ADR-012 + contrato de diarización v1 (PROPUESTA, fase D0)** —
  diarización efímera sin retención con pyannote
  speaker-diarization-community-1 (código MIT, pesos CC-BY-4.0 espejados
  en disco por el Operador; inferencia 100% local por subprocess Python
  con venv separado). Comando `diarize` CLI-only (sin tool MCP en v1):
  recibe audio de entrada en sólo lectura y devuelve turnos de hablante
  en modo EXCLUSIVO (única salida v1) sin persistir nada — la
  persistencia de embeddings, enrollment e identificación vive en el
  consumidor tequio. Entorno del subprocess fijado:
  `PYANNOTE_METRICS_ENABLED=0` (telemetría OFF) y `HF_HUB_OFFLINE=1`.
  Alta propuesta de `diar_failed` con causas cerradas; `engines.diar`
  ausente → `not_supported`. Topes EVALUABLES: `diar_max_duration_s`
  (default 14400) y `diar_max_wall_s` (default 7200). doctor: `diar`
  declarado-but-roto tumbará el exit (criterio phonon_ollama/lfm3;
  wiring en D1/D2). Enmienda quirúrgica del no-objetivo «WAV externo
  como entrada»: acotado a `listen`. D0 es sólo documentación; el
  contrato pasa a normativo con su aceptación y ronda adversarial
  (D3); ensayo vivo pendiente de autorización expresa del Operador.

- feat: **selección de entrada por nombre y preferencia externa
  (G2a/G2a2/G2b)** — `listen --device "<nombre-exacto>"` (CLI) y campo
  opcional `device` en la tool MCP `listen` (schema
  `additionalProperties:false` actualizado en el mismo commit): binding
  por NOMBRE (`:<nombre>` resuelto por AVFoundation al abrir, dentro
  del mismo proceso ffmpeg) — el índice del listado JAMÁS viaja (la
  selección por índice está rechazada: puede reordenarse hacia otro
  micrófono válido en silencio). Validación 0/1/N contra el listado
  ffmpeg fresco ANTES de abrir: 0 → `device_missing` (+ nombres
  disponibles, sólo CLI; MCP jamás los lleva), >1 homónimos →
  `device_missing` con «nombre ambiguo: N coincidencias», forma
  inválida (vacío, `:` o comillas, alias `default`/`none`) → `usage`,
  listado no verificable → `audio_device_error` con causa NUEVA
  `device_list_unavailable` (alta en el §5 del contrato de consumo:
  ni ausencia ni captura rota; sin abrir micrófono y sin invocar el
  ffmpeg de captura; jamás fallback a `:0`). Fuera de darwin con
  petición → `not_supported`; sin petición, conducta original intacta.
  G2a2: preferencia por defecto `engines.stt.input_device` (schema
  aditivo) que vive en matriz EXTERNA 0600 fuera de Git
  (`GLOSOMATA_CONFIG`) — la matriz versionada del repo jamás lleva
  valores personales de hardware; `config validate` juzga TIPO y
  FORMA (charset/alias, no presencia); precedencia
  `--device` > `input_device` > `:0` con revalidación en cada apertura
  y NO-FALLBACK; `doctor` la reporta como advisory informativo sin
  afectar el exit; `get_config` saneado sin la clave ni su valor (test
  que lo afirma). G2b: mute documentado en
  `contrato-hardware-v1.md` §12 (glosomata NO ofrece mute; omitir
  `speak`/`listen` es política del consumidor; el mute del sistema
  exige CoreAudio nativo, ADR) y §13 frontera de integración con el
  consumidor de voz (inventario compartido, semántica por referencia,
  control NO unificado). Residuales SIN atenuación en
  `contrato-hardware-v1.md` §10: el nombre NO es identidad estable,
  sin UID no hay garantía absoluta ante hotplug (build 8.1.1 sin
  `-audio_device_id`), exposición del nombre en argv declarada,
  binding físico `inconclusive` hasta ensayo vivo autorizado.

- feat: **inventario de dispositivos (`devices`, G0+G1)** — comando CLI
  (superficie estricta: sin flags, extra → `usage`) y 9ª tool MCP sin
  parámetros: lista dispositivos de audio del HOST LOCAL, sólo lectura,
  sin tocar `canal.lock` ni abrir micrófono. Dos fuentes con
  degradación honesta (`degraded: ["ffmpeg"|"system_profiler"]`):
  ffmpeg avfoundation (entradas con índice de backend; decisión por
  CONTENIDO aunque el exit final sea I/O error, como se observa en
  darwin) y `system_profiler SPAudioDataType -json` (defaults del SO;
  el default de ENTRADA se marca sobre las entradas ffmpeg por match de
  nombre, best-effort). Código nuevo de taxonomía
  `devices_unavailable` con causas cerradas
  `plataforma_no_soportada|ffmpeg_ausente|listado_ilegible` — jamás se
  infiere permiso o ausencia de un exit genérico. Límites declarados:
  ids NO estables, default del SO ≠ default usado, salida no
  seleccionable, residual de homónimos. Variable nueva
  `GLOSOMATA_SYSTEM_PROFILER`. Contrato nuevo
  `docs/specs/contrato-hardware-v1.md` (PROPUESTA) y contrato de
  consumo v1.2 en el mismo commit.

- feat: **`speak --text-stdin`** — el texto llega completo por stdin
  (UTF-8) en vez de `--text`: argv es visible en `ps` para otros
  usuarios locales, así que la superficie CLI aplica al texto de
  entrada la misma política que ADR-005 exige a los adaptadores.
  Adición compatible del contrato CLI v1: `--text` sigue igual; ambos
  o ninguno → `usage`; mismos límites y validaciones (tope
  `max_text_chars` → `text_too_long`) y reglas de vacío (stdin vacío o
  ausente = texto vacío). El plugin de OpenCode
  (`integrations/opencode/timbre-jarvis.js`) habla por `--text-stdin`:
  ninguna locución cruza argv, stdin queda cerrado tras escribir y el
  exit de `speak` se registra en el log como código (jamás texto);
  spawn y log inyectables para los tests del repo (sin `~/.config`, sin
  SDK, sin audio). MCP sin cambios (`speakMcp` inyecta el objeto
  directo). Cierra la dependencia 3 del plan LFM3 en el repo; la copia
  global de `~/.config/opencode/` queda pendiente de instalar.
- feat: C2.5/C2.4/C2.3/C2.1/C2.2 — errores de operación MCP siempre
  como JSON con código de taxonomía (desconocidos → `internal_error`),
  guía de reintentos/degradación para varios agentes, causas cerradas
  de audio sin inferir permisos de un exit ffmpeg, `busy_pid` sólo
  diagnóstico y `duration_ms` de `speak`/`listen` incluso en fallos.
  Un exit genérico de ffmpeg pasa de `mic_denied` a
  `audio_device_error`/`capture_failed` para no afirmar una causa no
  probada. La revisión adversarial cerró dos rutas STT: el lock se
  libera si falla la creación del temporal, y un WAV vacío o ilegible
  es `capture_failed` en vez de silencio inferido. Una señal `stop`
  llegada durante el arranque ya no se borra al adquirir el canal.
- feat: **tool MCP `get_config`** (P2.1, octava tool) — matriz
  SANEADA con whitelist estricta: `engines.tts[{id, adapter,
  selected, available, kill_switch:{max_latency_ms}}]`,
  `engines.stt{available}` y `constraints` — JAMÁS rutas del
  filesystem (curación de ronda 5 intacta: el agente MCP puede ser
  remoto; la config completa es canal del operador por CLI). Schema
  cerrado validado también en server (args inesperados → `usage`).
  Spec §MCP (8 tools), guía, contrato §1 y conteo en el mismo commit.
  Criterio: un agente MCP-only conoce disponibilidad y constraints
  sin ver una sola ruta del disco. Ronda adversarial absorbida: el
  saneador es fail-closed SOBRE LA FORMA — `constraints` pasa de
  passthrough a whitelist de claves conocidas con número finito;
  `id` fuera de patrón, `adapter` fuera de enum y
  `max_latency_ms` no numérico viajan como `null` (nunca verbatim;
  una config editada a mano es canal vigente); `arguments` array →
  `usage`; el test de no-divulgación exige `isError:false` y cubre
  rutas relativas; nuevo test con config envenenada a mano.
- feat: **`config set <archivo-json>`** (P1.2, ADR-008) — replace
  atómico de la matriz completa: candidato a temporal 0600 en el
  directorio del destino, validación completa sobre el temporal
  (schema + semántica + probes), backup previo junto al lock del
  canal (retención: últimas 5) y `rename`. Cualquier fallo →
  `config_write_failed` con el veredicto y el original intacto; el
  schema garantiza que jamás se persistan campos derivados. Semántica
  nueva compartida por `config validate`: ids únicos en engines.tts y
  exactamente un motor `selected:true` (el schema no puede
  expresarlo). Criterio: jamás queda una config rota tras un set.
  Ronda adversarial absorbida: sello de backup con milisegundos (la
  poda «últimas 5» es cronológica de verdad), `.gitignore` del
  temporal huérfano, y semántica observable documentada en el spec —
  destino 0600, ubicación de backups, resolución de rutas relativas
  contra el CWD del proceso, política de probes (todo motor declarado
  debe pasar) y reemplazo de symlinks por archivo regular.
- feat: **`config validate [--file <ruta>]`** (P1.3) — veredicto
  estilo `doctor`: estructura contra el schema formal (P0.2) + probes
  + kill_switch sobre la MISMA ruta que usará `config set`; JSON por
  stdout, stderr vacío, exit 0 sólo si todo lo declarado pasa (stt
  sin claves declaradas es no-disponible fail-closed, no config
  rota). Validador draft-07 promovido de tests a `src/schema.mjs`
  (runtime de estructura; probes siguen en `matriz.mjs`).
  `--file` juzga una candidata sin tocar la real. Criterio: validar
  antes de escribir es un comando, no una fe.
- feat: **`config list` y `config get <sección>`** (P1.1) — lectura
  CRUDA de la matriz por CLI (JSON tal cual en disco, sin probes ni
  campos derivados; la sección es lista cerrada
  `engines|constraints`, sin traversal — misma regla que
  `templates --show`). Criterio: un agente lee la config sin tocar
  el archivo. Spec §CLI v1, contrato §1 (10 comandos) y §3, README
  §Comandos en el mismo commit.
- feat: **schema formal de `glosomata.json`** (P0.2, ADR-008):
  `docs/schemas/glosomata-config-v1.schema.json`, cerrado contra el
  código — incorpora `script`/`rate`/`sample_rate` que el spec §matriz
  omitía; rangos nuevos con dientes (`rate` 50–500, `pitch_scale`
  0.8–1.2 declarados a tiempo de config — antes tarde y opacos en
  playback, `max_text_chars` tope duro 2000 — unificación P1.3),
  enums y piso de `kill_switch`, claves sin lector marcadas
  `deprecated` (anotación que no rechaza). Validador mínimo de
  draft-07 en tests (repo cero-dependencias) con controles positivos
  (example, config real del operador, config que ejerce TODAS las
  claves opcionales) y negativos (once rechazos) + vigilancia meta:
  el schema sólo usa palabras clave que el validador implementa.
  Ronda adversarial absorbida: schemas booleanos (true/false) y
  `items` tupla manejados fail-closed en el validador (antes puntos
  ciegos silenciosos), pattern sin flag (ECMA-262 como draft-07), y
  notas de `model` kokoro (exigido por el probe, no expresable como
  condicional) y `sample_rate` (debe coincidir con la tasa del
  modelo piper — sólo rotula el header WAV) en schema y spec.
- docs: alta de `config_write_failed` en la taxonomía cerrada (P0.3)
  — spec §CLI v1 y contrato §2.1: 17 originales + 1. Destinado a los
  fallos de la escritura gobernada de config (`config set`, P1.2);
  la taxonomía sólo crece.
- docs: **ADR-008 (configuración gobernada) ACEPTADO** — decisión
  humana explícita del operador (2026-10-17). P0.1 del plan v4
  ejecutado; sin barrido de docs: los no-objetivos siguen siendo
  verdad literal. Siguiente tarea del plan: P0.3 (alta de
  `config_write_failed` en spec §CLI v1 y contrato §2.1).
- docs: **cambio de alcance del plan de playground (v4, decisión del
  operador)** — el servidor HTTP, la UI y el selftest (P3–P5) migran a
  un proyecto aparte que consume glosomata por superficies
  contratadas (CLI/MCP); hogar por decidir. ADR-008 reescrito como
  «configuración gobernada» (renombrado; sin reapertura HTTP): el
  no-objetivo «sin servidor HTTP/socket» queda intacto y ningún
  documento canónico necesita barrido — el P0.1 de la v1 queda sin
  objeto. El plan reduce su alcance vigente a P0–P2; P3–P5 se
  conservan como especificación semilla para el plan del proyecto
  nuevo (la dependencia C2.5→serve migra con él).
- docs: plan de playground v3 — absorbe el análisis contra código
  2026-10-17: premisa de `pitch_scale` corregida (el rango 0.8–1.2 ya
  se aplica en el script, tarde y opaco), unificación de
  `max_text_chars` (H1) decidida en P0.2 y ejecutada en P1.3, enums y
  piso de `kill_switch`, endgame de las claves deprecated (remover, no
  cablear), forma exacta de `get_config` saneada (P2.1), precisiones
  de implementación de `serve` (P3.1: stdout contractual, `Host` sin
  puerto, self-SIGINT de `/stop`), rechazo de ids duplicados y
  política de `selected` en `config set` (P1.2), orden C2.5→P3.2 y
  decisión doctor todos-vs-≥1 antes de P5.1.
- docs: contrato de consumo §10 honesto — el `max_latency_ms` se
  declara, no se evalúa (el corte real es SIGKILL al grupo con poll de
  ~50 ms); antes prometía una latencia máxima verificada.
- ci: workflow de integración (`ci.yml`) — suite `node --test` en Node
  20 (mínimo contratado) y 24 (verificado) + gate de estructura
  `check_sizes.py` en cada PR y push a main. La verificación previa de
  los planes deja de depender de la disciplina manual del agente.
  Primera captura: skip de darwin sin `return` en ronda5 seguía
  corriendo el cuerpo en Node 20/Linux y envenenaba el exit del runner
  (Node ≥24 aborta el cuerpo en `t.skip`; el 20 no) — corregido al
  patrón `return t.skip` del resto de la suite.
- fix: SIGTERM termina el proceso — el handler sustituía la
  terminación por defecto y el servidor MCP sobrevivía a su propio
  shutdown. Trunca (flag + kill de grupos) con gracia de 250 ms: la
  salida es la NATURAL del proceso si se adelanta (p. ej. EOF de
  stdin), o `exit 143` si decide la gracia; en el CLI, el exit
  natural (truncado asentado) o 143. `SIGINT` conserva la semántica
  de sólo truncar: es la señal del `stop` cross-process (H2 del
  análisis previo al plan de playground; tests de señales por proceso
  real, `tests/canal.test.mjs`; ronda adversarial absorbida: salida
  natural vs 143 declarada en spec §CLI y §MCP, tests con limpieza y
  tope de espera).
- feat: negociación de `protocolVersion` en `initialize` — eco de la
  versión pedida si está soportada (`2024-11-05`), máximo soportado si
  no (C1.4; cierra el incremento C1 del plan de consumo).
- fix: forma de sesión v1 verificada en validate CLI y MCP — `schema`
  exacto obligatorio, objeto plano (JSON `null` ya no explota con
  TypeError fuera de taxonomía) y `ttl_min` malformado fail-closed
  (antes `'para_siempre'` comparaba contra NaN y la sesión nunca
  expiraba) (C1.3).
- fix: sesión acuñada sin plantilla (`template:null`) es modo libre —
  `validate` responde ok siempre (SPEC-2); antes `template_invalid`.
  El contador de turno se valida antes que la plantilla (C1.5).
- feat: MCP-only de primera clase (C1.1/C1.2) — tool `session_new`
  (misma acuñación que el CLI, TTL desde constraints) y
  `list_templates` con `turns`; un agente que sólo habla MCP completa
  un turno sin tocar el CLI.
- feat: `doctor` en CLI — diagnóstico de instalación con causas cerradas
  (node, config, motores TTS con `diagnostico()` por adaptador, whisper
  bin/model, ffmpeg por plataforma); `matriz` adjunta causa cerrada a
  cada motor no disponible y rechaza entradas no-objeto en `tts[]`;
  `disponible()` queda como envoltura de `diagnostico()`; helpers
  compartidos `rutaFfmpeg()`/`diagnosticoCaptura()`/`diagnosticoWhisper()`
  (una sola definición para listen/engines/doctor). Forma y conjunto
  cerrado de causas en contrato de consumo §7.1 (C0.2 del plan).
- docs: variables de entorno contractuales (`GLOSOMATA_CONFIG`,
  `GLOSOMATA_RUNTIME`, `GLOSOMATA_FFMPEG`) documentadas en la guía MCP y
  README (C0.3 del plan de consumo).
- feat: `version` en CLI y `serverInfo.version` del servidor MCP leídos
  de `package.json` — fuente única de versión, sin hardcode ni drift
  (C0.1 del plan de consumo).
- fix: ronda adversarial 5 — RMS de silencio sobre WAV real (el header de
  ffmpeg escribe `data` en offset 70, no 44: `mic_timeout` nunca disparaba
  con silencio real); guard de stop en la captura STT (reportaba
  `mic_denied` en vez de `stopped` ~5% de las veces); robo del lock
  atómico con `rename` (3 procesos podían dejar dos holders); kokoro
  exige `model` local (sin él, `from_pretrained` descargaba de red);
  config sin `engines` → `config_unreadable` (antes TypeError fuera de
  taxonomía); texto legítimo que inicia con `--` rechazado como `usage`
  falso vía MCP; probes honestos (piper/kokoro/say verifican plataforma y
  binario); TTL de sesión desde `constraints.session_ttl_min`; EPIPE de
  stdout MCP termina limpio; `list_engines` no expone rutas del STT.
- fix: MCP — errores JSON-RPC estándar (`-32601` método desconocido,
  `-32700` parse, `-32600` envelope, `-32602` params; antes colgaban al
  cliente o mataban el servidor), `ping`, escritura con reintento;
  tests MCP 2→15 (PR #2).
- docs: guía de consumo MCP (`docs/guia-mcp.md`), spec corregida
  (`session_abandoned` lo aplica el agente, no el núcleo — ADR-001;
  taxonomía completa con `audio_device_error`; semántica real de
  `listen`), archivos de comunidad, licencia visible en README y
  `package.json` (PR #3, tras ronda adversarial).

## [0.1.0-alpha.2] — 2026-08-18

- fix: escáner regex tokenizado — cierra bypass de ReDoS (`)` en clase
  de caracteres) y cadenas de cuantificadores; fuzz 20000 sin hallazgos.
- fix: inputSchemas MCP cerrados (`additionalProperties: false`) y
  rangos de `timeout_s` alineados con la validación interna.
- feat: captura de audio ALSA en Linux con fail-closed en el resto.

## [0.1.0-alpha.1] — 2026-08-17

- Cascarón verificable completo: F0–F3 (PR #1) — canal half-duplex con
  lockfile atómico, temporales 0700 y kill-switch cross-process; sesión
  efímera; plantillas v1 con dialecto regex lineal; CLI completa;
  servidor MCP stdio; motores TTS reales (say, Piper, Kokoro MLX) y STT
  whisper.cpp; suite de contratos.
- fix: ronda adversarial 3 sobre la implementación — 3 BLOCKER, 5 HIGH
  y MEDs cerrados (TOCTOU del lock, contaminación del protocolo MCP
  desde operaciones, drenaje de stderr en subprocesses).

[Unreleased]: https://github.com/kristhianmanue1/glosomata/compare/v0.1.0-alpha.2...HEAD
[0.1.0-alpha.2]: https://github.com/kristhianmanue1/glosomata/compare/v0.1.0-alpha.1...v0.1.0-alpha.2
[0.1.0-alpha.1]: https://github.com/kristhianmanue1/glosomata/releases/tag/v0.1.0-alpha.1
