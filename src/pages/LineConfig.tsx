import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  HardDrive,
  LayoutGrid,
  Lock,
  Plus,
  Router,
  Scan,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Wifi,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Header } from '../components/Header';
import { ModelFolderControls } from '../components/ModelFolderControls';
import { Panel } from '../components/Panel';
import {
  configService,
  linesService,
  systemService,
  validateLineConfigInput,
  type ConfigValidationErrors,
} from '../services';
import {
  type CameraMode,
  DEFAULT_ENABLED_METRICS,
  type DevModeStatus,
  type DiscoveredCamera,
  type EnabledMetricsConfig,
  type LineConfig,
  type PresenceConfigPayload,
  type ProductionLine,
  type Shift,
  type StorageStatus,
  type WifiNetworkInfo,
} from '../types';

type ConfigSection =
  'camera' | 'general' | 'metrics' | 'presence' | 'storage' | 'devmode';

const SECTIONS: Array<{ id: ConfigSection; label: string; icon: typeof Wifi }> = [
  { id: 'camera', label: 'Red de Cámara', icon: Wifi },
  { id: 'general', label: 'General y Turnos', icon: SlidersHorizontal },
  { id: 'metrics', label: 'Personalización', icon: LayoutGrid },
  { id: 'presence', label: 'Presencia / ROI', icon: Scan },
  { id: 'storage', label: 'Almacenamiento', icon: HardDrive },
  { id: 'devmode', label: 'Modo Dev y Modelo', icon: Shield },
];

const WEEKDAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
] as const;

const METRIC_ITEMS: Array<{
  key: keyof EnabledMetricsConfig;
  title: string;
  description: string;
}> = [
  {
    key: 'oee',
    title: 'OEE General y Desglose',
    description: 'Disponibilidad, rendimiento y calidad global de la línea.',
  },
  {
    key: 'quality',
    title: 'Calidad de Producción',
    description: 'Porcentaje de botellas aprobadas y gráfica de tendencia.',
  },
  {
    key: 'waste',
    title: 'Desperdicio y Costo',
    description: 'Conteo de defectos, porcentaje de merma y costo estimado.',
  },
  {
    key: 'capacity',
    title: 'Capacidad y Ritmo',
    description: 'Botellas por minuto, % nominal y producción por intervalo.',
  },
  {
    key: 'stops',
    title: 'Paros de Línea',
    description: 'Detección automática de paros mayores al umbral y tabla.',
  },
  {
    key: 'times',
    title: 'Tiempos de Alerta',
    description: 'Latencia de detección y tiempo de reacción del operador.',
  },
];

const INPUT_CLASS =
  'w-full rounded-lg bg-tria-bg border border-tria-border-strong focus:border-tria-logo-blue focus:ring-2 focus:ring-tria-logo-blue/25 px-3.5 py-2 text-sm text-tria-text placeholder:text-tria-muted/60 focus:outline-none transition-colors';

function createEmptyShift(index: number): Shift {
  return {
    id: `shift-${Date.now()}-${index}`,
    name: `Turno ${index + 1}`,
    startTime: '15:00',
    endTime: '23:00',
    days: [1, 2, 3, 4, 5],
  };
}

export function LineConfigPage() {
  const { id = '1' } = useParams<{ id: string }>();

  const [activeSection, setActiveSection] = useState<ConfigSection>('camera');
  const [line, setLine] = useState<ProductionLine | null>(null);
  const [loading, setLoading] = useState(true);

  // Red de Cámara
  const [cameraMode, setCameraMode] = useState<CameraMode>('ap');
  const [cameraIp, setCameraIp] = useState('');
  const [customStreamUrl, setCustomStreamUrl] = useState('');
  const [customHealthUrl, setCustomHealthUrl] = useState('');
  const [showAdvancedCamera, setShowAdvancedCamera] = useState(false);
  const [cameraSaving, setCameraSaving] = useState(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [discoveringCameras, setDiscoveringCameras] = useState(false);
  const [discoveredCameras, setDiscoveredCameras] = useState<DiscoveredCamera[]>([]);
  const [showWifiWizard, setShowWifiWizard] = useState(false);
  const [scanningWifi, setScanningWifi] = useState(false);
  const [wifiNetworks, setWifiNetworks] = useState<WifiNetworkInfo[]>([]);
  const [selectedSsid, setSelectedSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [provisioningWifi, setProvisioningWifi] = useState(false);
  const [wifiWizardMsg, setWifiWizardMsg] = useState<string | null>(null);

  // General y Turnos + Personalización
  const [nominalSpeed, setNominalSpeed] = useState('120');
  const [costPerBottle, setCostPerBottle] = useState('4.5');
  const [stopThreshold, setStopThreshold] = useState('30');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [enabledMetrics, setEnabledMetrics] = useState<EnabledMetricsConfig>(
    DEFAULT_ENABLED_METRICS
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errors, setErrors] = useState<ConfigValidationErrors>({});

  // Presencia / ROI
  const [presence, setPresence] = useState<PresenceConfigPayload | null>(null);
  const [presenceNotice, setPresenceNotice] = useState<string | null>(null);
  const [presenceSaving, setPresenceSaving] = useState(false);

  // Almacenamiento
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  // Modo Dev y seguridad
  const [devModeStatus, setDevModeStatus] = useState<DevModeStatus>({
    locked: false,
    has_pin: false,
  });
  const [devCurrentPin, setDevCurrentPin] = useState('');
  const [devNewPin, setDevNewPin] = useState('');
  const [devBusy, setDevBusy] = useState(false);
  const [devFeedback, setDevFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSavedNotice(false);
    setCameraNotice(null);
    setCameraError(null);
    setPresenceNotice(null);
    setCleanupNotice(null);

    Promise.all([
      linesService.getLine(id),
      configService.getConfig(id),
      systemService.getPresenceConfig(),
      systemService.getStorageStatus(),
      systemService.getDevModeStatus(),
    ])
      .then(([lineData, cfg, presenceData, storageData, devStatus]) => {
        if (!active) return;
        setLine(lineData);
        if (lineData) {
          setCameraMode(lineData.cameraMode ?? 'ap');
          setCameraIp(lineData.cameraIp ?? '');
          setCustomStreamUrl(lineData.cameraUrl ?? '');
          setCustomHealthUrl(lineData.cameraHealthUrl ?? '');
        }
        if (cfg) {
          setNominalSpeed(String(cfg.nominalSpeedPerMin));
          setCostPerBottle(String(cfg.costPerBottle));
          setStopThreshold(String(cfg.stopThresholdSeconds));
          setShifts(cfg.shifts);
          setEnabledMetrics({
            ...DEFAULT_ENABLED_METRICS,
            ...(cfg.enabledMetrics ?? {}),
          });
        } else {
          setNominalSpeed('');
          setCostPerBottle('');
          setStopThreshold('30');
          setShifts([]);
          setEnabledMetrics(DEFAULT_ENABLED_METRICS);
        }
        setPresence(presenceData);
        setStorage(storageData);
        setDevModeStatus(devStatus);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const handleShiftChange = (shiftId: string, patch: Partial<Shift>) => {
    setSavedNotice(false);
    setShifts((prev) => prev.map((s) => (s.id === shiftId ? { ...s, ...patch } : s)));
  };

  const handleToggleDay = (shiftId: string, dayValue: number) => {
    setSavedNotice(false);
    setShifts((prev) =>
      prev.map((s) => {
        if (s.id !== shiftId) return s;
        const exists = s.days.includes(dayValue);
        const days = exists
          ? s.days.filter((d) => d !== dayValue)
          : [...s.days, dayValue].sort((a, b) => a - b);
        return { ...s, days };
      })
    );
  };

  const saveLineConfiguration = async (validateInputs: boolean): Promise<boolean> => {
    setSavedNotice(false);
    if (validateInputs) {
      const nextErrors = validateLineConfigInput({
        nominalSpeed,
        costPerBottle,
        stopThreshold,
        shifts,
      });
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) {
        return false;
      }
    }

    const payload: LineConfig = {
      lineId: id,
      nominalSpeedPerMin: Number(nominalSpeed) > 0 ? Number(nominalSpeed) : 120,
      costPerBottle: Number(costPerBottle) >= 0 ? Number(costPerBottle) : 0,
      currency: 'MXN',
      stopThresholdSeconds:
        Number(stopThreshold) > 0 ? Math.round(Number(stopThreshold)) : 30,
      shifts,
      enabledMetrics,
    };

    setSaving(true);
    try {
      await configService.saveConfig(payload);
      setSavedNotice(true);
      return true;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDevLock = async (targetLocked: boolean) => {
    setDevBusy(true);
    setDevFeedback(null);
    try {
      const next = await systemService.updateDevModeLock({
        locked: targetLocked,
        pin: devCurrentPin.trim() || undefined,
      });
      setDevModeStatus(next);
      setDevCurrentPin('');
      setDevFeedback({
        kind: 'success',
        message: next.locked
          ? 'Modo Dev bloqueado. Los operadores ya no pueden modificar dataset ni umbral.'
          : 'Modo Dev habilitado.',
      });
    } catch (err) {
      setDevFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el bloqueo de Modo Dev.',
      });
    } finally {
      setDevBusy(false);
    }
  };

  const handleSaveDevPin = async (e: FormEvent) => {
    e.preventDefault();
    setDevBusy(true);
    setDevFeedback(null);
    try {
      const next = await systemService.updateDevModeLock({
        locked: devModeStatus.locked,
        pin: devCurrentPin.trim() || undefined,
        new_pin: devNewPin.trim(),
      });
      setDevModeStatus(next);
      setDevCurrentPin('');
      setDevNewPin('');
      setDevFeedback({
        kind: 'success',
        message: 'PIN de Modo Dev guardado correctamente.',
      });
    } catch (err) {
      setDevFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'No se pudo guardar el PIN.',
      });
    } finally {
      setDevBusy(false);
    }
  };

  const handleClearDevPin = async () => {
    setDevBusy(true);
    setDevFeedback(null);
    try {
      const next = await systemService.updateDevModeLock({
        locked: devModeStatus.locked,
        pin: devCurrentPin.trim() || undefined,
        clear_pin: true,
      });
      setDevModeStatus(next);
      setDevCurrentPin('');
      setDevNewPin('');
      setDevFeedback({
        kind: 'success',
        message: 'PIN eliminado.',
      });
    } catch (err) {
      setDevFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'No se pudo quitar el PIN.',
      });
    } finally {
      setDevBusy(false);
    }
  };

  const handleGeneralSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await saveLineConfiguration(true);
  };

  const handleSaveMetrics = async () => {
    await saveLineConfiguration(false);
  };

  const handleSaveCamera = async (e: FormEvent) => {
    e.preventDefault();
    setCameraNotice(null);
    setCameraError(null);

    if (cameraMode === 'router' && !cameraIp.trim() && !customStreamUrl.trim()) {
      setCameraError('Ingresa la IP de la cámara asignada por tu router.');
      return;
    }

    if (!linesService.updateLineCamera) return;
    setCameraSaving(true);
    try {
      const updated = await linesService.updateLineCamera(id, {
        cameraMode,
        cameraIp: cameraMode === 'ap' ? '192.168.4.1' : cameraIp.trim() || null,
        cameraUrl: showAdvancedCamera ? customStreamUrl.trim() || null : null,
        cameraHealthUrl: showAdvancedCamera ? customHealthUrl.trim() || null : null,
      });
      setLine(updated);
      setCustomStreamUrl(updated.cameraUrl ?? '');
      setCustomHealthUrl(updated.cameraHealthUrl ?? '');
      setCameraNotice('Conexión de cámara guardada correctamente.');
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la configuración de cámara.'
      );
    } finally {
      setCameraSaving(false);
    }
  };

  const handleSavePresence = async (e: FormEvent) => {
    e.preventDefault();
    if (!presence) return;
    setPresenceNotice(null);
    setPresenceSaving(true);
    try {
      const updated = await systemService.savePresenceConfig(presence);
      if (updated) setPresence(updated);
      setPresenceNotice('Parámetros de presencia y ROI actualizados.');
    } finally {
      setPresenceSaving(false);
    }
  };

  const handleCleanupStorage = async () => {
    setCleanupNotice(null);
    const res = await systemService.cleanupStorage();
    if (res) {
      setCleanupNotice(
        `Limpieza completada: ${res.deleted} imágenes antiguas eliminadas.`
      );
      const nextStatus = await systemService.getStorageStatus();
      setStorage(nextStatus);
    }
  };

  const handleDiscoverCameras = async () => {
    setCameraError(null);
    setCameraNotice(null);
    setDiscoveringCameras(true);
    try {
      const list = await systemService.discoverCameras();
      setDiscoveredCameras(list);
      if (list.length === 0) {
        setCameraError(
          'No se detectó ninguna cámara TRIA en tu red local. Verifica que esté encendida en el mismo Wi-Fi.'
        );
      } else if (list.length === 1) {
        setCameraIp(list[0].ip);
        setCameraNotice(`Cámara detectada en ${list[0].ip} (${list[0].mode}).`);
      } else {
        setCameraNotice(
          `Se encontraron ${list.length} cámaras. Selecciona una de la lista.`
        );
      }
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Error al buscar cámaras en la red.'
      );
    } finally {
      setDiscoveringCameras(false);
    }
  };

  const handleScanCameraWifi = async () => {
    setWifiWizardMsg(null);
    setCameraError(null);
    setScanningWifi(true);
    try {
      const host = cameraIp.trim() || '192.168.4.1';
      const nets = await systemService.scanCameraWifi(host);
      setWifiNetworks(nets);
      if (nets.length > 0 && !selectedSsid) {
        setSelectedSsid(nets[0].ssid);
      }
      setWifiWizardMsg(
        nets.length > 0
          ? `Se encontraron ${nets.length} redes 2.4 GHz.`
          : 'No se encontraron redes Wi-Fi cercanas.'
      );
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Conecta tu PC primero al Wi-Fi TRIA-CAM (192.168.4.1) para escanear.'
      );
    } finally {
      setScanningWifi(false);
    }
  };

  const handleProvisionWifi = async () => {
    if (!selectedSsid.trim()) {
      setCameraError('Selecciona o escribe el nombre de la red Wi-Fi.');
      return;
    }
    setWifiWizardMsg(null);
    setCameraError(null);
    setProvisioningWifi(true);
    try {
      const host = cameraIp.trim() || '192.168.4.1';
      const res = await systemService.provisionCameraWifi(
        selectedSsid.trim(),
        wifiPassword,
        host
      );
      if (res.ip) {
        setCameraIp(res.ip);
      }
      setWifiWizardMsg(
        `¡Cámara conectada a "${selectedSsid}"! IP asignada: ${res.ip ?? 'tria-cam.local'}. Ya puedes volver tu PC al mismo Wi-Fi y guardar.`
      );
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'No se pudo conectar la cámara al Wi-Fi.'
      );
    } finally {
      setProvisioningWifi(false);
    }
  };

  const routerPreviewUrl = cameraIp.trim()
    ? `http://${cameraIp
        .trim()
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '')}:81/stream`
    : 'http://<IP-DE-TU-CAMARA>:81/stream';

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <div className="w-full bg-tria-panel border-b border-tria-border px-4 sm:px-6 py-3.5 tria-ruler-top">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/lineas/${id}`}
              aria-label="Volver a la línea"
              className="p-2 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border text-tria-text transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg sm:text-xl font-bold text-tria-text truncate">
              Configuración — {line?.name ?? `Línea ${id}`}
            </h1>
          </div>

          <Link
            to={`/lineas/${id}/indicadores`}
            className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          >
            Ver indicadores
          </Link>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-6 py-6">
        <div className="max-w-[1600px] mx-auto space-y-5">
          {/* Navegación por secciones */}
          <nav
            aria-label="Secciones de configuración"
            className="flex flex-wrap border-b border-tria-border gap-1"
          >
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const isSelected = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(sec.id);
                    setSavedNotice(false);
                  }}
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue ${
                    isSelected
                      ? 'border-tria-logo-blue text-tria-logo-blue bg-tria-panel/60'
                      : 'border-transparent text-tria-muted hover:text-tria-text hover:bg-tria-panel/30'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </nav>

          <Panel className="overflow-hidden">
            {loading ? (
              <p className="text-center text-tria-muted py-10 text-sm">
                Cargando configuración...
              </p>
            ) : (
              <>
                {/* SECCIÓN 1: RED DE CÁMARA */}
                {activeSection === 'camera' && (
                  <form
                    onSubmit={handleSaveCamera}
                    className="divide-y divide-tria-border"
                  >
                    <div className="p-5 sm:p-6">
                      <h2 className="text-base font-bold text-tria-text">
                        Conexión de la cámara ESP32-S3
                      </h2>
                      <p className="text-xs sm:text-sm text-tria-muted mt-1">
                        Elige cómo se conecta esta línea a la cámara sin escribir URLs
                        técnicas manualmente.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-tria-border">
                      <button
                        type="button"
                        onClick={() => setCameraMode('ap')}
                        className={`p-5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
                          cameraMode === 'ap'
                            ? 'bg-tria-action/[0.08]'
                            : 'bg-tria-panel hover:bg-tria-elevated/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="inline-flex items-center gap-2 text-sm font-bold text-tria-text">
                            <Wifi className="w-4 h-4 text-tria-logo-blue" />
                            Modo Directo (AP)
                          </span>
                          {cameraMode === 'ap' && (
                            <span className="rounded bg-tria-action/20 border border-tria-logo-blue/60 px-2 py-0.5 text-[11px] font-bold text-tria-logo-blue">
                              Activo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-tria-muted leading-relaxed">
                          Conecta la PC directamente al WiFi de la cámara ESP32-S3.
                          Opera 100% sin internet usando{' '}
                          <span className="text-tria-logo-blue font-semibold tabular-nums">
                            192.168.4.1
                          </span>
                          .
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCameraMode('router')}
                        className={`p-5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
                          cameraMode === 'router'
                            ? 'bg-tria-action/[0.08]'
                            : 'bg-tria-panel hover:bg-tria-elevated/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="inline-flex items-center gap-2 text-sm font-bold text-tria-text">
                            <Router className="w-4 h-4 text-[#56D364]" />
                            Red Local / Router
                          </span>
                          {cameraMode === 'router' && (
                            <span className="rounded bg-tria-action/20 border border-tria-logo-blue/60 px-2 py-0.5 text-[11px] font-bold text-tria-logo-blue">
                              Activo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-tria-muted leading-relaxed">
                          Cámara y PC conectadas al mismo router con internet. Solo
                          ingresa la IP local asignada a la cámara.
                        </p>
                      </button>
                    </div>

                    {cameraMode === 'router' ? (
                      <div className="divide-y divide-tria-border">
                        <div className="p-5 sm:p-6 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor="camera-ip"
                              className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted"
                            >
                              IP de la cámara en tu red
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleDiscoverCameras()}
                              disabled={discoveringCameras}
                              className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/60 hover:border-tria-action disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                            >
                              <Search className="w-3.5 h-3.5" />
                              {discoveringCameras
                                ? 'Buscando en red...'
                                : 'Detectar cámara automáticamente'}
                            </button>
                          </div>

                          <input
                            id="camera-ip"
                            type="text"
                            value={cameraIp}
                            onChange={(e) => setCameraIp(e.target.value)}
                            placeholder="192.168.1.50 o tria-cam.local"
                            className={INPUT_CLASS}
                          />

                          {discoveredCameras.length > 1 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {discoveredCameras.map((cam) => (
                                <button
                                  key={cam.ip}
                                  type="button"
                                  onClick={() => setCameraIp(cam.ip)}
                                  className="rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border-strong px-3 py-1 text-xs text-tria-text tabular-nums"
                                >
                                  {cam.ip} ({cam.ssid || cam.mode})
                                </button>
                              ))}
                            </div>
                          )}

                          <p className="text-xs text-tria-muted">
                            Stream detectado:{' '}
                            <span className="text-tria-logo-blue font-semibold tabular-nums">
                              {routerPreviewUrl}
                            </span>
                          </p>
                        </div>

                        {/* Asistente Wi-Fi en 3 clics */}
                        <div className="p-5 sm:p-6 space-y-3 bg-tria-bg/40">
                          <button
                            type="button"
                            onClick={() => setShowWifiWizard((prev) => !prev)}
                            className="w-full flex items-center justify-between text-left text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-tria-text focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
                          >
                            <span>
                              ¿Cambiaste de casa o planta? Configurar Wi-Fi de la cámara
                              en 3 clics
                            </span>
                            {showWifiWizard ? (
                              <ChevronUp className="w-4 h-4 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 shrink-0" />
                            )}
                          </button>

                          {showWifiWizard && (
                            <div className="space-y-3 pt-3 border-t border-tria-border text-xs">
                              <p className="text-tria-muted leading-relaxed">
                                1. Conecta esta PC al Wi-Fi de la cámara (
                                <span className="text-tria-logo-blue font-semibold">
                                  TRIA-CAM
                                </span>
                                ).
                                <br />
                                2. Escanea las redes 2.4 GHz cercanas, elige tu Wi-Fi y
                                envía la contraseña.
                                <br />
                                3. Vuelve tu PC a tu Wi-Fi normal para tener internet +
                                cámara juntos.
                              </p>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleScanCameraWifi()}
                                  disabled={scanningWifi}
                                  className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3 py-1.5 text-xs font-semibold text-tria-text"
                                >
                                  <Wifi className="w-3.5 h-3.5 text-tria-logo-blue" />
                                  {scanningWifi
                                    ? 'Escaneando...'
                                    : 'Buscar redes Wi-Fi cercanas'}
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label
                                    htmlFor="wifi-ssid-select"
                                    className="block text-tria-muted mb-1"
                                  >
                                    Red Wi-Fi (2.4 GHz)
                                  </label>
                                  {wifiNetworks.length > 0 ? (
                                    <select
                                      id="wifi-ssid-select"
                                      value={selectedSsid}
                                      onChange={(e) => setSelectedSsid(e.target.value)}
                                      className={INPUT_CLASS}
                                    >
                                      {wifiNetworks.map((net) => (
                                        <option key={net.ssid} value={net.ssid}>
                                          {net.ssid} ({net.rssi} dBm)
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      id="wifi-ssid-select"
                                      type="text"
                                      value={selectedSsid}
                                      onChange={(e) => setSelectedSsid(e.target.value)}
                                      placeholder="Nombre de tu Wi-Fi"
                                      className={INPUT_CLASS}
                                    />
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor="wifi-pass-input"
                                    className="block text-tria-muted mb-1"
                                  >
                                    Contraseña del Wi-Fi
                                  </label>
                                  <input
                                    id="wifi-pass-input"
                                    type="password"
                                    value={wifiPassword}
                                    onChange={(e) => setWifiPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className={INPUT_CLASS}
                                  />
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleProvisionWifi()}
                                  disabled={provisioningWifi}
                                  className="rounded-md bg-tria-arrow-bg/15 hover:bg-tria-arrow-bg/25 border border-tria-arrow-bg/50 disabled:opacity-60 px-4 py-1.5 text-xs font-semibold text-[#56D364]"
                                >
                                  {provisioningWifi
                                    ? 'Conectando cámara...'
                                    : 'Conectar cámara a este Wi-Fi'}
                                </button>
                                {wifiWizardMsg && (
                                  <span className="text-[#56D364] font-medium">
                                    {wifiWizardMsg}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="px-5 sm:px-6 py-4 bg-tria-bg/40 text-xs text-tria-muted space-y-1">
                        <p className="font-semibold text-tria-text">
                          Pasos rápidos de conexión directa:
                        </p>
                        <p>1. Enciende la ESP32-S3 y conecta esta PC a su red WiFi.</p>
                        <p>
                          2. El stream se conectará automáticamente a{' '}
                          <span className="text-tria-logo-blue font-semibold tabular-nums">
                            http://192.168.4.1:81/stream
                          </span>
                          .
                        </p>
                      </div>
                    )}

                    <div className="px-5 sm:px-6 py-4 space-y-3">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedCamera((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-tria-muted hover:text-tria-text focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
                      >
                        {showAdvancedCamera ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        Opciones avanzadas (URL personalizada)
                      </button>

                      {showAdvancedCamera && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                          <div>
                            <label
                              htmlFor="custom-stream-url"
                              className="block text-xs text-tria-muted mb-1"
                            >
                              URL completa de stream
                            </label>
                            <input
                              id="custom-stream-url"
                              type="text"
                              value={customStreamUrl}
                              onChange={(e) => setCustomStreamUrl(e.target.value)}
                              placeholder="http://192.168.4.1:81/stream"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="custom-health-url"
                              className="block text-xs text-tria-muted mb-1"
                            >
                              URL de salud (/health)
                            </label>
                            <input
                              id="custom-health-url"
                              type="text"
                              value={customHealthUrl}
                              onChange={(e) => setCustomHealthUrl(e.target.value)}
                              placeholder="http://192.168.4.1/health"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-tria-muted">
                        Nota: Si otra línea comparte la misma cámara física, habilitar
                        esta línea deshabilitará automáticamente la anterior.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-tria-bg/40">
                      <div>
                        {cameraNotice && (
                          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#56D364]">
                            <Check className="w-4 h-4" />
                            {cameraNotice}
                          </span>
                        )}
                        {cameraError && (
                          <span className="text-sm text-[#FF7B72]" role="alert">
                            {cameraError}
                          </span>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={cameraSaving}
                        className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-60 px-5 py-2 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                      >
                        {cameraSaving ? 'Guardando...' : 'Guardar red de cámara'}
                      </button>
                    </div>
                  </form>
                )}

                {/* SECCIÓN 2: GENERAL Y TURNOS */}
                {activeSection === 'general' && (
                  <form
                    onSubmit={handleGeneralSubmit}
                    noValidate
                    className="divide-y divide-tria-border"
                  >
                    <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label
                          htmlFor="nominal-speed"
                          className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted mb-1.5"
                        >
                          Velocidad nominal (botellas/min)
                        </label>
                        <input
                          id="nominal-speed"
                          type="number"
                          step="any"
                          min="0"
                          value={nominalSpeed}
                          onChange={(e) => {
                            setNominalSpeed(e.target.value);
                            setSavedNotice(false);
                          }}
                          placeholder="120"
                          className={`${INPUT_CLASS} tabular-nums`}
                        />
                        {errors.nominalSpeed && (
                          <p className="text-[#FF7B72] text-xs mt-1.5" role="alert">
                            {errors.nominalSpeed}
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="cost-bottle"
                          className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted mb-1.5"
                        >
                          Costo por botella (MXN)
                        </label>
                        <input
                          id="cost-bottle"
                          type="number"
                          step="0.01"
                          min="0"
                          value={costPerBottle}
                          onChange={(e) => {
                            setCostPerBottle(e.target.value);
                            setSavedNotice(false);
                          }}
                          placeholder="4.50"
                          className={`${INPUT_CLASS} tabular-nums`}
                        />
                        {errors.costPerBottle && (
                          <p className="text-[#FF7B72] text-xs mt-1.5" role="alert">
                            {errors.costPerBottle}
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="stop-threshold"
                          className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted mb-1.5"
                        >
                          Umbral de paro X (segundos)
                        </label>
                        <input
                          id="stop-threshold"
                          type="number"
                          step="1"
                          min="1"
                          value={stopThreshold}
                          onChange={(e) => {
                            setStopThreshold(e.target.value);
                            setSavedNotice(false);
                          }}
                          placeholder="30"
                          className={`${INPUT_CLASS} tabular-nums`}
                        />
                        {errors.stopThreshold && (
                          <p className="text-[#FF7B72] text-xs mt-1.5" role="alert">
                            {errors.stopThreshold}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="p-5 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-tria-text">
                            Horario de turnos
                          </h2>
                          <p className="text-xs text-tria-muted">
                            Los turnos pueden cruzar la medianoche (ej. 22:00 a 06:00).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSavedNotice(false);
                            setShifts((prev) => [
                              ...prev,
                              createEmptyShift(prev.length),
                            ]);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                        >
                          <Plus className="w-4 h-4" />
                          Agregar turno
                        </button>
                      </div>

                      {errors.shifts && (
                        <p className="text-[#FF7B72] text-xs" role="alert">
                          {errors.shifts}
                        </p>
                      )}

                      {shifts.length === 0 ? (
                        <p className="text-sm text-tria-muted py-5 text-center border-t border-tria-border">
                          Sin turnos configurados. Agrega al menos un turno.
                        </p>
                      ) : (
                        <div className="border-t border-tria-border divide-y divide-tria-border">
                          {shifts.map((shift, idx) => (
                            <div key={shift.id} className="py-4 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                                <div className="sm:col-span-5">
                                  <label
                                    htmlFor={`shift-name-${shift.id}`}
                                    className="block text-xs text-tria-muted mb-1"
                                  >
                                    Nombre del turno {idx + 1}
                                  </label>
                                  <input
                                    id={`shift-name-${shift.id}`}
                                    type="text"
                                    value={shift.name}
                                    onChange={(e) =>
                                      handleShiftChange(shift.id, {
                                        name: e.target.value,
                                      })
                                    }
                                    className={INPUT_CLASS}
                                  />
                                </div>

                                <div className="sm:col-span-3">
                                  <label
                                    htmlFor={`shift-start-${shift.id}`}
                                    className="block text-xs text-tria-muted mb-1"
                                  >
                                    Inicio
                                  </label>
                                  <input
                                    id={`shift-start-${shift.id}`}
                                    type="time"
                                    value={shift.startTime}
                                    onChange={(e) =>
                                      handleShiftChange(shift.id, {
                                        startTime: e.target.value,
                                      })
                                    }
                                    className={`${INPUT_CLASS} tabular-nums`}
                                  />
                                </div>

                                <div className="sm:col-span-3">
                                  <label
                                    htmlFor={`shift-end-${shift.id}`}
                                    className="block text-xs text-tria-muted mb-1"
                                  >
                                    Fin
                                  </label>
                                  <input
                                    id={`shift-end-${shift.id}`}
                                    type="time"
                                    value={shift.endTime}
                                    onChange={(e) =>
                                      handleShiftChange(shift.id, {
                                        endTime: e.target.value,
                                      })
                                    }
                                    className={`${INPUT_CLASS} tabular-nums`}
                                  />
                                </div>

                                {/* Acción destructiva aislada */}
                                <div className="sm:col-span-1 flex justify-end pl-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSavedNotice(false);
                                      setShifts((prev) =>
                                        prev.filter((s) => s.id !== shift.id)
                                      );
                                    }}
                                    aria-label={`Quitar ${shift.name}`}
                                    className="p-2 rounded-md border border-dashed border-tria-rec/45 text-[#FF7B72] hover:bg-tria-rec/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-rec"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {WEEKDAYS.map((day) => {
                                  const selected = shift.days.includes(day.value);
                                  return (
                                    <button
                                      key={day.value}
                                      type="button"
                                      onClick={() =>
                                        handleToggleDay(shift.id, day.value)
                                      }
                                      className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue ${
                                        selected
                                          ? 'bg-tria-action/20 border-tria-logo-blue text-tria-logo-blue'
                                          : 'bg-tria-bg border-tria-border text-tria-muted hover:text-tria-text'
                                      }`}
                                    >
                                      {day.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-tria-bg/40">
                      <div>
                        {savedNotice && (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#56D364]"
                          >
                            <Check className="w-4 h-4" />
                            Cambios guardados
                          </span>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-60 px-6 py-2 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                      >
                        {saving ? 'Guardando...' : 'Guardar'}
                      </button>
                    </div>
                  </form>
                )}

                {/* SECCIÓN 3: PERSONALIZACIÓN DE MÉTRICAS */}
                {activeSection === 'metrics' && (
                  <div className="divide-y divide-tria-border">
                    <div className="p-5 sm:p-6">
                      <h2 className="text-base font-bold text-tria-text">
                        Personalización de indicadores
                      </h2>
                      <p className="text-xs sm:text-sm text-tria-muted mt-1">
                        Activa o desactiva qué métricas y gráficas se muestran en el
                        panel de Indicadores de esta planta/línea.
                      </p>
                    </div>

                    <div className="divide-y divide-tria-border">
                      {METRIC_ITEMS.map((item) => {
                        const enabled = enabledMetrics[item.key];
                        return (
                          <label
                            key={item.key}
                            className={`px-5 sm:px-6 py-4 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                              enabled
                                ? 'bg-tria-action/[0.06] hover:bg-tria-action/[0.1]'
                                : 'bg-tria-panel hover:bg-tria-elevated/60'
                            }`}
                          >
                            <div>
                              <p className="text-sm font-bold text-tria-text">
                                {item.title}
                              </p>
                              <p className="text-xs text-tria-muted mt-0.5">
                                {item.description}
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={(e) => {
                                setSavedNotice(false);
                                setEnabledMetrics((prev) => ({
                                  ...prev,
                                  [item.key]: e.target.checked,
                                }));
                              }}
                              className="h-4 w-4 rounded accent-tria-action focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                            />
                          </label>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-tria-bg/40">
                      <div>
                        {savedNotice && (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#56D364]"
                          >
                            <Check className="w-4 h-4" />
                            Preferencias guardadas
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveMetrics()}
                        className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-60 px-6 py-2 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                      >
                        {saving ? 'Guardando...' : 'Guardar métricas'}
                      </button>
                    </div>
                  </div>
                )}

                {/* SECCIÓN 4: PRESENCIA Y ROI */}
                {activeSection === 'presence' && (
                  <div className="divide-y divide-tria-border">
                    <div className="p-5 sm:p-6">
                      <h2 className="text-base font-bold text-tria-text">
                        Detección de presencia y zona de interés (ROI)
                      </h2>
                      <p className="text-xs sm:text-sm text-tria-muted mt-1">
                        Ajusta la región normalizada (0.0 a 1.0) y la sensibilidad con
                        la que se detecta cada botella centrada.
                      </p>
                    </div>

                    {!presence ? (
                      <p className="text-sm text-tria-muted p-6">
                        Conecta el backend local (FastAPI) para ajustar los parámetros
                        en vivo de presencia y ROI.
                      </p>
                    ) : (
                      <form
                        onSubmit={handleSavePresence}
                        className="divide-y divide-tria-border"
                      >
                        <div className="p-5 sm:p-6 space-y-5">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                            {(
                              [
                                { key: 'x', label: 'ROI X' },
                                { key: 'y', label: 'ROI Y' },
                                { key: 'width', label: 'Ancho' },
                                { key: 'height', label: 'Alto' },
                              ] as const
                            ).map((field) => (
                              <div key={field.key}>
                                <label className="block text-xs text-tria-muted mb-1">
                                  {field.label}
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="1"
                                  value={presence.roi[field.key]}
                                  onChange={(e) =>
                                    setPresence({
                                      ...presence,
                                      roi: {
                                        ...presence.roi,
                                        [field.key]: Number(e.target.value),
                                      },
                                    })
                                  }
                                  className={`${INPUT_CLASS} tabular-nums`}
                                />
                              </div>
                            ))}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div>
                              <label className="block text-xs text-tria-muted mb-1">
                                Sensibilidad (5–120)
                              </label>
                              <input
                                type="number"
                                min="5"
                                max="120"
                                value={presence.presence_detector.sensitivity}
                                onChange={(e) =>
                                  setPresence({
                                    ...presence,
                                    presence_detector: {
                                      ...presence.presence_detector,
                                      sensitivity: Number(e.target.value),
                                    },
                                  })
                                }
                                className={`${INPUT_CLASS} tabular-nums`}
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-tria-muted mb-1">
                                Área mínima en ROI (0.01–1.0)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                max="1"
                                value={presence.presence_detector.min_area_ratio}
                                onChange={(e) =>
                                  setPresence({
                                    ...presence,
                                    presence_detector: {
                                      ...presence.presence_detector,
                                      min_area_ratio: Number(e.target.value),
                                    },
                                  })
                                }
                                className={`${INPUT_CLASS} tabular-nums`}
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-tria-muted mb-1">
                                Estabilidad (segundos)
                              </label>
                              <input
                                type="number"
                                step="0.05"
                                min="0"
                                max="10"
                                value={presence.presence_detector.stability_seconds}
                                onChange={(e) =>
                                  setPresence({
                                    ...presence,
                                    presence_detector: {
                                      ...presence.presence_detector,
                                      stability_seconds: Number(e.target.value),
                                    },
                                  })
                                }
                                className={`${INPUT_CLASS} tabular-nums`}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-tria-bg/40">
                          <div>
                            {presenceNotice && (
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#56D364]">
                                <Check className="w-4 h-4" />
                                {presenceNotice}
                              </span>
                            )}
                          </div>
                          <button
                            type="submit"
                            disabled={presenceSaving}
                            className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-60 px-6 py-2 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                          >
                            {presenceSaving ? 'Guardando...' : 'Guardar presencia'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* SECCIÓN 5: ALMACENAMIENTO Y NUBE */}
                {activeSection === 'storage' && (
                  <div className="divide-y divide-tria-border">
                    <div className="p-5 sm:p-6">
                      <h2 className="text-base font-bold text-tria-text">
                        Almacenamiento local y sincronización
                      </h2>
                      <p className="text-xs sm:text-sm text-tria-muted mt-1">
                        Arquitectura Local-First sobre SQLite con retención automática y
                        columna{' '}
                        <span className="text-tria-logo-blue font-semibold">
                          synced
                        </span>{' '}
                        lista para nube futura.
                      </p>
                    </div>

                    {storage ? (
                      <div className="divide-y divide-tria-border">
                        {storage.lowDiskSpace && (
                          <div className="bg-tria-alert/10 px-5 sm:px-6 py-4 flex items-center gap-3 text-sm text-tria-alert">
                            <AlertTriangle className="w-5 h-5 shrink-0" />
                            <span>
                              Espacio libre bajo ({storage.freeMb} MB disponibles,
                              mínimo recomendado {storage.minFreeDiskMb} MB).
                            </span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-tria-border">
                          <div className="p-5 sm:p-6">
                            <p className="text-xs text-tria-muted">Espacio libre</p>
                            <p className="text-lg font-bold text-tria-text mt-1 tabular-nums">
                              {storage.freeMb.toLocaleString()} MB
                            </p>
                          </div>
                          <div className="p-5 sm:p-6">
                            <p className="text-xs text-tria-muted">Política de fotos</p>
                            <p className="text-lg font-bold text-tria-text mt-1">
                              {storage.imagePolicy}
                            </p>
                          </div>
                          <div className="p-5 sm:p-6">
                            <p className="text-xs text-tria-muted">Retención</p>
                            <p className="text-lg font-bold text-tria-text mt-1 tabular-nums">
                              {storage.retentionDays} días
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-tria-bg/40">
                          <span className="text-xs text-[#56D364] font-medium">
                            {cleanupNotice ?? ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCleanupStorage()}
                            className="rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-4 py-2 text-xs sm:text-sm font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                          >
                            Limpiar capturas vencidas ahora
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-tria-muted p-6">
                        El estado del disco y limpieza automática se muestran cuando el
                        backend FastAPI está conectado.
                      </p>
                    )}
                  </div>
                )}
                {/* SECCIÓN 6: MODO DEV Y CARPETA DE MODELO */}
                {activeSection === 'devmode' && (
                  <div className="divide-y divide-tria-border">
                    <div className="p-5 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-tria-text">
                            Control de Modo Dev
                          </h2>
                          <p className="text-xs sm:text-sm text-tria-muted mt-1">
                            Habilita o bloquea el acceso a captura de dataset,
                            resultados de examen y calibración en vivo del umbral.
                          </p>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${
                            devModeStatus.locked
                              ? 'bg-tria-alert/15 border-tria-alert/40 text-tria-alert'
                              : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                          }`}
                        >
                          {devModeStatus.locked ? (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              Bloqueado
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              Habilitado
                            </>
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        {devModeStatus.has_pin && (
                          <input
                            type="password"
                            value={devCurrentPin}
                            onChange={(e) => setDevCurrentPin(e.target.value)}
                            placeholder="PIN actual"
                            aria-label="PIN actual de Modo Dev"
                            className="w-44 rounded-lg bg-tria-bg border border-tria-border-strong px-3 py-2 text-sm text-tria-text focus:outline-none focus:border-tria-logo-blue"
                          />
                        )}

                        {devModeStatus.locked ? (
                          <button
                            type="button"
                            disabled={devBusy}
                            onClick={() => void handleToggleDevLock(false)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 px-4 py-2 text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-white disabled:opacity-50 transition-colors"
                          >
                            <Unlock className="w-4 h-4" />
                            <span>Desbloquear Modo Dev</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={devBusy}
                            onClick={() => void handleToggleDevLock(true)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-4 py-2 text-xs sm:text-sm font-semibold text-tria-text disabled:opacity-50 transition-colors"
                          >
                            <Lock className="w-4 h-4 text-tria-alert" />
                            <span>Bloquear Modo Dev</span>
                          </button>
                        )}
                      </div>

                      <form
                        onSubmit={(e) => void handleSaveDevPin(e)}
                        className="pt-4 border-t border-tria-border space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="dev-new-pin"
                            className="text-xs font-semibold uppercase tracking-wider text-tria-muted"
                          >
                            PIN opcional (4 a 16 caracteres)
                          </label>
                          <span className="text-xs text-tria-muted">
                            {devModeStatus.has_pin ? 'PIN configurado' : 'Sin PIN'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <input
                            id="dev-new-pin"
                            type="password"
                            value={devNewPin}
                            onChange={(e) => setDevNewPin(e.target.value)}
                            placeholder={
                              devModeStatus.has_pin ? 'Nuevo PIN' : 'Establecer PIN'
                            }
                            aria-label="Nuevo PIN de Modo Dev"
                            className="w-48 rounded-lg bg-tria-bg border border-tria-border-strong px-3 py-2 text-sm text-tria-text focus:outline-none focus:border-tria-logo-blue"
                          />
                          <button
                            type="submit"
                            disabled={devBusy || devNewPin.trim().length < 4}
                            className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 px-4 py-2 text-xs font-semibold text-tria-logo-blue hover:text-white disabled:opacity-50 transition-colors"
                          >
                            {devModeStatus.has_pin ? 'Cambiar PIN' : 'Guardar PIN'}
                          </button>
                          {devModeStatus.has_pin && (
                            <button
                              type="button"
                              disabled={devBusy}
                              onClick={() => void handleClearDevPin()}
                              className="rounded-md border border-dashed border-tria-rec/60 px-3 py-2 text-xs font-semibold text-[#FF7B72] hover:bg-tria-rec/10 disabled:opacity-50 transition-colors"
                            >
                              Quitar PIN
                            </button>
                          )}
                        </div>
                      </form>

                      {devFeedback && (
                        <div
                          role={devFeedback.kind === 'error' ? 'alert' : 'status'}
                          className={`rounded-md border px-3 py-2 text-xs ${
                            devFeedback.kind === 'error'
                              ? 'bg-tria-rec/10 border-tria-rec/40 text-[#FF7B72]'
                              : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                          }`}
                        >
                          {devFeedback.message}
                        </div>
                      )}
                    </div>

                    <div className="p-5 sm:p-6 space-y-3">
                      <div>
                        <h3 className="text-base font-bold text-tria-text">
                          Carpeta del modelo (models/)
                        </h3>
                        <p className="text-xs sm:text-sm text-tria-muted mt-1">
                          Copia tu carpeta{' '}
                          <code className="text-tria-text">models/</code> en la ruta
                          local o cárgala directamente desde aquí sin reiniciar TRIA.
                        </p>
                      </div>
                      <ModelFolderControls />
                    </div>
                  </div>
                )}
              </>
            )}
          </Panel>
        </div>
      </main>
    </div>
  );
}
