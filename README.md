# TRIA — Sistema Local de Visión Artificial para Inspección Industrial

[![CI](https://github.com/whitiue/TRIA/actions/workflows/ci.yml/badge.svg)](https://github.com/whitiue/TRIA/actions/workflows/ci.yml)

**TRIA** es una aplicación local-first (100% offline en operación) para detectar botellas plásticas defectuosas en línea de producción, generar alertas sonoras y visuales en tiempo real, y calcular indicadores operativos (**OEE**, capacidad, calidad, desperdicio, tiempos y paros).

---

## Arquitectura

- **Frontend / Escritorio (`src/`, `src-tauri/`):** React 18 + TypeScript + Vite + Tailwind CSS + Zustand + Recharts, empaquetable como aplicación de escritorio **Windows** con **Tauri v2**.
- **Backend local (`backend/`):** Python 3.12 + FastAPI + Uvicorn + OpenCV + SQLite (SQLAlchemy) + ONNX Runtime + WebSocket `/ws` (compilable como _sidecar_ con PyInstaller).
- **Entrenamiento offline (`train.py`, `backend/detector/train.py`):** Enfoque híbrido con **PatchCore** (`anomalib`) + clasificador multiclase ligero exportados a ONNX (`models/`), evaluados de forma independiente contra `dataset/eval/`.
- **Cámara (`firmware/esp32s3_cam/esp32s3_cam.ino`):** ESP32-S3 AI Cam (DFRobot) con streaming MJPEG, health check, modo AP directo (`192.168.4.1`) y provisión Wi-Fi hacia router desde la app.

---

## Requisitos previos

- **Node.js >= 22** (recomendado **24** según `.nvmrc`)
- **Python 3.12**
- **Rust stable** (solo si compilas Tauri localmente)
- **PyTorch / Anomalib** (solo si ejecutas entrenamiento con `train.py`)

---

## Configuración

1. **Variables de entorno (`.env`):** copia `.env.example` a `.env` y ajusta según tu entorno (`VITE_USE_MOCKS=false`, `VITE_API_BASE_URL=http://localhost:8000`, `VITE_WS_BASE_URL=ws://localhost:8000`, `TRIA_AUTH_SECRET`, `TRIA_ADMIN_PASSWORD`).
2. **Backend (`backend/config.yaml`):** controla `app.mode` (`desktop` | `web`), `camera`, `roi`, `presence_detector`, `dataset`, `detector`, `storage`, `server.cors_origins` y bloqueo de Modo Dev (`app.dev_mode_locked`, `app.dev_mode_pin_hash`).
3. **App de escritorio empaquetada (`TRIA_DATA_DIR`):** cuando TRIA corre empaquetado en Windows, usa `%LOCALAPPDATA%\TRIA\` para `config.yaml`, `data/` (SQLite y snapshots), `dataset/` y `models/` (también detecta una carpeta `models/` colocada junto a `TRIA.exe`). Si aún no existen modelos ONNX, la app arranca en **modo seguro** sin generar falsas alarmas.

---

## Conexión de cámara ESP32-S3

- **AP Directo (offline):** conecta la PC al Wi-Fi `TRIA-CAM` y usa `http://192.168.4.1:81/stream` (`http://192.168.4.1/health`).
- **Red Local / Router:** en `/lineas/:id/configuracion` → **Red de Cámara**, usa la detección automática o el asistente Wi-Fi de 3 clics para guardar las credenciales en la ESP32-S3.

---

## Flujo de IA offline y Modo Dev

1. **Habilitar / bloquear Modo Dev:** desde `/lineas/:id/configuracion` → **Modo Dev y Modelo** puedes habilitar o bloquear el Modo Dev (con **PIN opcional** almacenado como hash `bcrypt`). Cuando está bloqueado, sus herramientas y endpoints (`dataset`, `detector/meta`, `detector/threshold`) quedan protegidos (`403`).
2. **Captura de dataset (`train/` y `eval/`):** abre **Modo Dev** en la línea de botellas para capturar fondo vacío y fotos separadas en **Entrenar** (`dataset/train/`) y **Examen** (`dataset/eval/`) por categoría (`good`, `mal_estado`, `sin_tapa`, `sin_sello`, `poco_liquido`, `nulo_liquido`).
3. **Entrenamiento offline:**
   ```bash
   pip install -r backend/requirements-train.txt
   python train.py --check-only
   python train.py
   ```
   Si quieres entrenar usando los datos de la app instalada en Windows, define `TRIA_DATA_DIR=%LOCALAPPDATA%\TRIA` o pasa `--config %LOCALAPPDATA%\TRIA\config.yaml`.
4. **Cargar carpeta `models/`:** copia `patchcore.onnx`, `defect_classifier.onnx` y `model_meta.json` en `%LOCALAPPDATA%\TRIA\models\` o usa **Cargar carpeta de modelo** y **Recargar modelo** desde **Configuración → Modo Dev y Modelo** o dentro de **Modo Dev** (sin reiniciar TRIA).
5. **Evaluación y calibración en vivo:** en **Modo Dev** puedes revisar métricas reales por categoría/matriz de confusión (`ModelEvalPanel`) y ajustar/guardar el umbral en caliente con vista previa en vivo (`LiveCalibrationPanel`).

---

## Comandos de desarrollo y pruebas

### Frontend

```bash
npm install
npm run dev        # Servidor Vite en http://localhost:5173
npm run lint       # ESLint + Prettier
npm run typecheck  # tsc --noEmit
npm test           # Pruebas unitarias (Vitest)
npm run test:e2e   # Pruebas E2E (Playwright)
npm run build      # Compilación en dist/
```

### Backend

```bash
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 127.0.0.1 --port 8000
pytest -v
```

### Docker (frontend)

```bash
docker compose up
docker compose run --rm test
docker compose --profile dev up frontend-dev
```

---

## Empaquetado de escritorio Windows (Tauri)

### Compilación en GitHub Actions (recomendado)

El flujo `.github/workflows/release.yml` compila automáticamente el _sidecar_ Python con PyInstaller y los instaladores **Windows** (`.exe` NSIS y `.msi`) con Tauri:

- **Manual:** ve a **Actions → Release Desktop Windows (Tauri) → Run workflow** y descarga el artefacto `tria-windows-installer`.
- **Por tag de versión:** crea y sube un tag `v*` (ej. `v1.0.0`) para publicar un draft release con los instaladores.

> Los modelos pesados (`models/*.onnx`) no se incluyen en el repositorio ni en el instalador. Al instalar TRIA en la PC, colócalos en `%LOCALAPPDATA%\TRIA\models\` o cárgalos desde **Configuración → Modo Dev y Modelo**.

### Compilación local en Windows

```powershell
npm run backend:build   # Genera src-tauri/binaries/tria-backend-x86_64-pc-windows-msvc.exe
npm run tauri:dev       # Ejecución en desarrollo
npm run tauri:build     # Genera instaladores .exe / .msi en src-tauri/target/release/bundle/
```

---

## Indicadores y fórmulas (`src/lib/metrics/`)

Las métricas se muestran tanto en el resumen en vivo de `/lineas/:id` (respetando `enabledMetrics`) como en `/lineas/:id/indicadores`, actualizándose automáticamente vía WebSocket. Todas las divisiones entre cero devuelven `null` (`—`).

- **Tiempo programado**: intersecciones de turnos configurados (incluyendo cruce de medianoche) dentro del rango seleccionado.
- **Capacidad**: `botellas/min = total / minutos_transcurridos_en_turno`, `botellas/h = botellas/min × 60`, `% vs nominal = (botellas/min / velocidad_nominal) × 100`.
- **Calidad**: `(botellas_correctas / total) × 100`.
- **Desperdicio**: conteo, `% desperdicio = (defectuosas / total) × 100`, `costo (MXN) = defectuosas × costo_por_botella`.
- **Tiempos**: ritmo entre botellas, latencia de alerta (`alertedAt − detectedAt`) y tiempo de reacción (`attendedAt − alertedAt`).
- **Paros**: intervalos mayores a `stopThresholdSeconds` dentro de un turno activo (incluyendo paro **En curso**).
- **OEE**: `Disponibilidad × Rendimiento × Calidad`.

---

## Estructura del proyecto

```text
src/
  assets/       Recursos gráficos, fuentes locales empaquetadas y audios de alerta
  components/   Componentes (VideoPlayer, DatasetCapturePanel, ModelEvalPanel, LiveCalibrationPanel, LineMetricsSummary, ModelFolderControls, etc.)
  hooks/        Hooks (useLineLiveRefresh)
  lib/metrics/  Funciones puras de cálculo y formateo (shifts, stops, kpis, charts, computeMetrics, format)
  pages/        Pantallas (/login, /lineas, /lineas/:id, /lineas/:id/configuracion, /lineas/:id/indicadores, /alertas)
  services/     Capa desacoplada (realServices.ts, mockServices.ts)
  store/        Estado global con Zustand (sesión y alertas)
backend/
  api/          Routers FastAPI (auth, lines, config, alerts, metrics, stops, ws)
  camera/       Stream MJPEG, presencia/ROI, dataset y descubrimiento Wi-Fi
  db/           SQLite (SQLAlchemy), repositorio y retención/espacio en disco
  detector/     Detector abstracto, MockDetector, OnnxAnomalyDetector, preprocesamiento y train.py
  entry.py      Punto de entrada para el sidecar PyInstaller
  tests/        Suite pytest (Etapas 1 a 6)
src-tauri/      Configuración Rust/Tauri v2 e íconos para instalador Windows
scripts/        build-backend.ps1 (compilación de sidecar PyInstaller)
firmware/       Firmware ESP32-S3 AI Cam
e2e/            Pruebas E2E con Playwright
```
