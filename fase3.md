# TRIA — Plan y Contexto de la Etapa 3 (Fase 3)

> **Propósito de este documento:** Servir como guía completa para el siguiente chat encargado de implementar la **Etapa 3** de TRIA, una vez que el usuario haya terminado de capturar sus fotos reales de **Entrenamiento** y **Examen**.

---

## 1. Estado actual al cierre de la Etapa 2
- **Etapa 1 y Etapa 2 completadas y verificadas** (`9 passed` en backend `pytest -v`, `35 passed` en frontend `vitest`).
- **Dataset dividido en 2 splits independientes (`backend/camera/dataset.py` + `DatasetCapturePanel.tsx`):**
  - `dataset/train/` (`good/`, `defect/mal_estado/`, `defect/sin_tapa/`, `defect/poco_liquido/`, `defect/nulo_liquido/`) — aquí quedaron migradas las primeras 45 fotos y aquí se capturan las imágenes de aprendizaje.
  - `dataset/eval/` (mismas subcarpetas) — reservado para fotos independientes de **Examen** (botellas o momentos distintos a `train/`) para medir el aprendizaje real sin sesgo.
- **Pipeline y persistencia listos (`backend/camera/pipeline.py`, `backend/detector/model.py`, `backend/db/`):**
  - `Detector` abstracto + `MockDetector` funcionando e integrado con SQLite (`bottles`, `alerts` con `synced`) y WebSocket (`/ws`).
  - `create_detector` en `backend/detector/model.py` ya contempla `detector.type == "onnx"` (actualmente lanza `NotImplementedError` hasta implementar `OnnxAnomalyDetector` en esta Etapa 3).
- **Hardware / Cámara:**
  - Firmware `firmware/esp32s3_cam/esp32s3_cam.ino` con almacenamiento Wi-Fi en NVS (`Preferences`), fallback a AP `TRIA-CAM` (`192.168.4.1`) y provisión en 3 clics desde la app.

---

## 2. Arquitectura y decisiones acordadas para Etapa 3

### A. Enfoque Híbrido (Anomalías + Clasificación de Defecto)
El usuario requiere que el sistema **no solo distinga Buena vs. Defecto**, sino que además indique **qué tipo de defecto** ocurrió (`mal_estado`, `sin_tapa`, `poco_liquido`, `nulo_liquido`):
1. **Detector de anomalías (`anomalib` — PatchCore):**
   - Entrena **únicamente** con `dataset/train/good/` (aprende la normalidad de la botella).
   - Permite detectar anomalías generales o defectos inesperados mediante un `score` continuo respecto a `detector.threshold`.
2. **Clasificador multiclase de defectos (ligero, exportado a ONNX):**
   - Entrena con `dataset/train/good/` y todas las subcarpetas con muestras en `dataset/train/defect/*` (`mal_estado`, `sin_tapa`, `poco_liquido`, `nulo_liquido`).
   - Cuando el detector determina anomalía (o en conjunto con PatchCore), asigna el `defect_type` concreto para que las alertas en TRIA y SQLite muestren el defecto específico.
   - *(Confirmar con el usuario al iniciar Etapa 3 cómo prefiere combinar ambos scores si hubiera desacuerdo entre PatchCore y el clasificador).*

### B. Evaluación honesta contra `dataset/eval/`
- **Prohibido evaluar con las mismas fotos de `train/`** o reportar métricas inventadas.
- `train.py` debe evaluar automáticamente sobre `dataset/eval/` y reportar en consola + `models/model_meta.json`:
  1. **Falsos positivos** en `dataset/eval/good/`.
  2. **Tasa de detección (recall) y distribución de `score`** (mínimo, promedio, máximo) por separado para cada subcarpeta de `dataset/eval/defect/*`.
  3. **Matriz de confusión** del clasificador de defectos sobre `dataset/eval/` para identificar exactamente dónde existen deficiencias.

### C. Perfiles por producto
- Un modelo entrenado con un envase específico (ej. *Coca-Cola 600 ml*) **no debe mezclarse** con otro envase diferente (ej. *Pepsi 600 ml*), ya que forma, tapa, etiqueta y nivel de líquido cambian y dispararían falsos defectos.
- En el diseño de `models/` y `config.yaml`, dejar prevista la estructura limpia para poder manejar distintos modelos/perfiles por producto o línea en el futuro sin reescribir código.

### D. Operación 100% Offline en Producción
- El entrenamiento (`train.py`) se ejecuta **en la PC** antes de operar.
- En tiempo de ejecución (`uvicorn backend.main:app`), el backend **nunca requiere internet ni reentrena**: solo carga los archivos locales ONNX y JSON con `onnxruntime` (ya incluido en `backend/requirements.txt`).

---

## 3. Plan técnico de implementación (Etapa 3)

### 1. Script de entrenamiento y evaluación (`train.py` o `backend/detector/train.py`)
- Leer configuración base (`backend/config.yaml`: `dataset.base_dir`, `detector.input_size`, `detector.onnx_model_path`, `detector.model_meta_path`).
- Verificar conteos mínimos en `dataset/train/` y `dataset/eval/` antes de entrenar (avisando claramente si falta alguna categoría).
- Entrenar **PatchCore** (`anomalib`) únicamente con `dataset/train/good/` y exportar a `models/patchcore.onnx`.
- Entrenar clasificador multiclase ligero (ej. backbone preentrenado / PyTorch exportado a `models/defect_classifier.onnx`) con `dataset/train/` (usando data augmentation moderada acorde a línea de producción, sin distorsionar nivel de líquido).
- Evaluar ambos modelos contra `dataset/eval/` y calcular:
  - Umbral sugerido (`suggested_threshold`) a partir de `eval/good/` vs `eval/defect/`.
  - Métricas reales por clase y por anomalía.
- Guardar `models/model_meta.json` con:
  - `trained_at`, `train_counts`, `eval_counts`, `classes`, `input_size`, `suggested_threshold`, `calibrated_threshold`, y `eval_metrics`.

### 2. Detector ONNX en producción (`backend/detector/model.py`)
- Implementar `OnnxAnomalyDetector(Detector)`:
  - Carga `models/patchcore.onnx`, `models/defect_classifier.onnx` (si existe) y `models/model_meta.json` al iniciar.
  - Preprocesa el recorte `roi_crop` (BGR → RGB, resize a `input_size`, normalización exacta usada en `train.py` — **compartir helper/constantes** para no duplicar ni desalinear preprocesamiento).
  - `predict(image) -> DetectionResult(score, is_defect, defect_type, threshold)`:
    - Evalúa anomalía contra el umbral (`calibrated_threshold` / `config.detector.threshold`).
    - Si `is_defect == True`, clasifica la etiqueta (`Sin tapa`, `Mal estado`, `Poco líquido`, `Nulo líquido`).
- Actualizar `create_detector` en `backend/detector/model.py` para instanciar `OnnxAnomalyDetector` cuando `detector.type == "onnx"`.
- Mantener `MockDetector` intacto para pruebas automatizadas sin archivos `.onnx`.

### 3. Pruebas y verificación
- Pruebas unitarias en `backend/tests/test_etapa3.py` (con modelos ONNX sintéticos/ligeros en `tmp_path` o fixture para que corran en CI/Docker sin requerir GPU ni dataset pesado):
  - Preprocesamiento consistente, carga de `model_meta.json`, inferencia de `OnnxAnomalyDetector`, selección vía `create_detector` e integración con `VisionPipeline`.
- Prueba real en PC con el usuario: ejecutar `train.py` sobre sus fotos reales de `dataset/train/` y `dataset/eval/`, revisar las métricas reales obtenidas, activar `detector.type: "onnx"` en `backend/config.yaml` y validar en vivo con la cámara ESP32-S3.

---

## 4. Qué NO entra en Etapa 3 (queda para Etapa 4)
- **Etapa 4:**
  - **Modo calibración en vivo** en la interfaz mostrando el `score` en tiempo real por cada botella para ajustar `detector.threshold` con botellas físicas en línea y guardarlo en `backend/config.yaml` / `models/model_meta.json`.
  - **Actualización final de `README.md`** con guía completa de dataset, entrenamiento, calibración, modos `desktop` / `web` y empaquetado.

---

## 5. Reglas para la siguiente IA
- **Cero redundancias:** reutilizar `backend/config.py`, `DatasetCaptureManager`, `VisionPipeline` y `DetectionResult` existentes; el preprocesamiento de imagen entre entrenamiento (`train.py`) e inferencia (`OnnxAnomalyDetector`) debe ser idéntico.
- **No inventar resultados:** todas las métricas y tasas de precisión deben salir de evaluaciones reales sobre `dataset/eval/`.
- **Si hay la mínima duda antes de empezar (ej. dependencias de `anomalib`/`torch` en la PC del usuario o regla de decisión entre PatchCore y el clasificador), preguntar primero al usuario antes de modificar código.**
