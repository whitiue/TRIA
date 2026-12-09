# TRIA — Plan y Contexto de la Etapa 2 (Fase 2)

> **Propósito de este documento:** Servir como contexto completo y editable para el siguiente chat encargado de implementar la **Etapa 2** de TRIA.

---

## 1. Resumen del estado actual (Etapa 1 completada)
- **Qué es TRIA:** Sistema local-first de visión artificial para detectar botellas de plástico defectuosas en líneas de producción usando una cámara **ESP32-S3 AI Cam** (stream MJPEG en `192.168.4.1:81/stream`).
- **Ya funciona:**
  - Lectura estable de video en hilo único (`backend/camera/stream.py`).
  - Detección de presencia y estabilidad en ROI (`backend/camera/presence.py`).
  - Captura de dataset por categorías (`backend/camera/dataset.py`) y panel en el frontend (`src/components/DatasetCapturePanel.tsx`).
  - Estructura base de FastAPI (`backend/main.py`) y frontend React + TypeScript + Vite + Tailwind + Zustand (`src/`).
- **Pendiente (archivos placeholder vacíos actualmente):**
  - `backend/detector/model.py`
  - `backend/db/database.py`, `backend/db/models.py`
  - `backend/schemas/schemas.py`
  - `backend/api/` (`alerts.py`, `ws.py`, `config.py`, `lines.py`, `metrics.py`, `stops.py`, `auth.py`)
  - Conexión real en `src/services/realServices.ts` (actualmente con `TODO`).

---

## 2. Decisiones de arquitectura acordadas para Etapa 2

### A. Sistema Híbrido: Modo App (Desktop) vs. Modo Web
El mismo código soporta ambos modos mediante configuración (`app_mode: desktop | web` en `backend/config.yaml`):
1. **Modo Desktop / App (Tauri — Local-First, Offline):**
   - **Primer inicio con login, luego sesión persistente:** al instalar o abrir la app por primera vez sí pide iniciar sesión (por seguridad y para vincular la PC al usuario/líneas correspondientes), y después mantiene la sesión guardada localmente para no volver a pedirla en cada arranque (salvo cierre de sesión explícito).
   - Opera 100% sin internet contra SQLite y la cámara local.
   - Cuando hay internet, puede vincular líneas o sincronizar datos hacia la nube.
2. **Modo Web (Remoto / Multi-usuario):**
   - **Login obligatorio siempre:** cada vez que se accede desde un navegador remoto exige iniciar sesión (JWT con expiración estándar).
   - **Permisos por línea:** Cada línea de producción está asignada a un usuario/supervisor (ej. *Pablo → Línea 1*, *Pedro → Línea 2*, *Operador/Admin → Todas*). Cada cuenta solo ve y supervisa sus líneas asignadas.

### B. Local-First + Sincronización a la Nube
- **SQLite es la fuente de verdad principal** (todo se guarda primero localmente, haya o no internet).
- Las tablas `bottles` y `alerts` incluyen columna `synced` (`0` = pendiente, `1` = sincronizado) y `line_id`.
- Se diseñará pensando en una interfaz desacoplada (`CloudSyncProvider`) para poder conectar **Supabase** de forma temporal o un **servidor propio de la empresa** en el futuro, eligiendo qué subir (datos/métricas y/o fotos) y cuándo (manual o automático al detectar internet).

### C. Red de la Cámara (AP Directo vs. Router con Internet)
- **Modo Directo (AP de la cámara):** PC conectada al WiFi de la ESP32-S3 (`192.168.4.1`), 100% offline.
- **Modo Red Local / Router (STA):** Cámara y PC conectadas al mismo router con internet (la cámara usa su IP local asignada).
- **Interfaz visual mejorada:** Al conectarse o desde Configuración, mostrar una interfaz limpia y amigable (selector visual tipo tarjetas/toggle) para cambiar fácilmente entre *Modo Directo (AP)* y *Modo Red/Router (IP personalizada)* sin escribir URLs técnicas a mano.

### D. Mejoras de UI/UX en Configuración y Control de Cámara por Línea
1. **Configuración organizada por secciones** (evitar que se vea amontonada):
   - **Red de Cámara:** Apartado dedicado y sencillo para elegir el método de conexión (AP vs. Router/IP).
   - **Personalización (Métricas):** Apartado donde cada fábrica/usuario pueda activar o elegir qué métricas medir (por ahora incluir métricas de ejemplo/base como OEE, calidad, desperdicio, tiempos de ciclo/paro, listas para ajustar después a lo que pida cada planta).
   - **Otras secciones ordenadas:** General/Línea, Presencia/ROI, Almacenamiento/Nube.
2. **Switch/Botón de cámara habilitada/deshabilitada y Modo Dev oculto:**
   - **Botón Habilitado / Deshabilitado (software):** En **Botellas**, **Llantas** y **Refrescos**, agregar un botón claro que diga **Deshabilitado / Apagado** (solo deshabilita/pausa la vista o consumo en esa pestaña a nivel software, sin apagar ni desconectar físicamente la cámara ESP32-S3).
   - **Modo Dev (`dev mode`) en botón escondido:** En la pestaña de **Botellas**, ocultar el acceso a `dev mode` en un botón discreto/escondido:
     - **Activado:** muestra todas las herramientas de entrenamiento (`DatasetCapturePanel`, pruebas de sonido, etc.).
     - **Desactivado:** muestra únicamente una vista de cámara normal de producción (sin herramientas de entrenamiento).
   - **Claridad para el usuario (App y Web):** Que sea muy fácil de entender cómo conectar las cámaras (pasos guiados o indicadores claros) y cómo personalizar las métricas que mide cada línea, dejando la columna `synced` lista para conectar servidores en la nube más adelante sin ser obligatoria en Etapa 2.

### E. Seguridad (obligatorio en Etapa 2)
- **Secretos y contraseñas:** `auth_secret` en `.env` (nunca fijo en `config.yaml` si se sube a Git); contraseñas en SQLite con `bcrypt` / `argon2`.
- **Protección de endpoints en Modo Web:** `/ws` y `/lines/{id}/stream` exigen token JWT cuando `app_mode == web`.
- **Protección de Modo Dev:** Aunque el botón sea temporal para prototipo/entrenamiento, en `web` los endpoints `/dataset/*`, `/camera/background` y `/presence/config` solo responden a rol `admin`.
- **Cámara nunca expuesta directo a internet:** La ESP32-S3 usa HTTP plano; en `web` remoto todo pasa siempre por el backend (detrás de HTTPS/WSS).
- **Exclusividad por cámara física:** Si dos líneas comparten la misma URL/cámara física, habilitarla en una pestaña deshabilita automáticamente la anterior para no saturar la ESP32-S3.

---

## 3. Plan técnico dividido en 2 partes (Etapa 2A y Etapa 2B)

### Etapa 2A — Backend, Base de Datos, Seguridad y Pruebas (Docker)
1. **Configuración (`backend/config.yaml`, `backend/config.py`, `.env`):**
   - Sección `app` (`mode: desktop | web`, usuario local por defecto), `detector` (`type: mock | onnx`), `storage` (SQLite, retención en días, alerta de espacio libre) y `auth_secret` en `.env`.
2. **Base de datos SQLite (`backend/db/database.py`, `backend/db/models.py`):**
   - Tablas `users` (con `password_hash` bcrypt/argon2 y `role`), `lines` (`camera_url`, `owner_id`, `is_active`), `bottles` y `alerts` (con `line_id` y `synced`).
   - Política de guardado de imágenes, limpieza automática por días y alerta de espacio libre en disco.
3. **Interfaz `Detector` + `MockDetector` (`backend/detector/model.py`):**
   - `predict(image) -> {score, is_defect}` integrado en `VisionPipeline` para evaluar cada botella, guardarla en SQLite y generar alerta si hay defecto.
4. **API REST, Auth y WebSocket (`backend/api/`, `backend/schemas/`):**
   - `auth.py` (JWT; en `desktop` primer login + sesión persistente, en `web` login siempre), `lines.py` (permisos por usuario y exclusividad de cámara compartida), `alerts.py`, `metrics.py`, `stops.py`, `ws.py` (con JWT en `web`).
5. **Pruebas en Docker (`backend/tests/`):**
   - Tests con `pytest` para `MockDetector`, SQLite (`bottles`, `alerts`, `synced`), limpieza por días, espacio en disco, auth/permisos y WebSocket.

### Etapa 2B — Frontend, Configuración por Secciones y Modo Dev
1. **Conexión real (`src/services/realServices.ts`):**
   - Reemplazar los `TODO` consumiendo `/auth`, `/lines`, `/alerts`, `/metrics` y `/ws`.
   - Flujo de login híbrido (`desktop`: primer login y persistencia; `web`: login siempre).
2. **Rediseño de Configuración (`/lineas/:id/configuracion`):**
   - Organizada por secciones claras: **Red de Cámara** (selector visual AP Directo vs. Router/IP), **Personalización** (métricas activables/desactivables de ejemplo), **Presencia/ROI**, **Almacenamiento**.
3. **Control de cámara y Modo Dev oculto:**
   - Botón **Habilitado / Deshabilitado** (software) en **Botellas**, **Llantas** y **Refrescos** (si comparten cámara física, activar una deshabilita la otra).
   - Botón discreto/escondido de **Modo Dev** en **Botellas** para mostrar/ocultar el panel de entrenamiento y pruebas de sonido.

---

## 4. Qué NO entra en Etapa 2 (queda para Etapas 3 y 4)
- **Etapa 3:** Script `train.py` con `anomalib` (PatchCore) entrenando en PC con `dataset/good/`, exportación a ONNX y `OnnxAnomalyDetector`.
- **Etapa 4:** Modo calibración en vivo del umbral con botellas reales y actualización final de `README.md`.
