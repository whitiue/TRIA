import { useEffect, useRef } from 'react';
import { alertsService, systemService } from '../services';

/**
 * Suscribe una vista a eventos `bottle_detected` y `alert_created` de la línea,
 * coalesciendo ráfagas cercanas en un solo refresco.
 */
export function useLineLiveRefresh(
  lineId: string,
  onLiveChange: () => void,
  debounceMs = 150
): void {
  const callbackRef = useRef(onLiveChange);
  callbackRef.current = onLiveChange;

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        callbackRef.current();
      }, debounceMs);
    };

    const unsubBottles = systemService.subscribeBottleDetections(lineId, schedule);
    const unsubAlerts = alertsService.subscribe(lineId, schedule);

    return () => {
      window.clearTimeout(timer);
      unsubBottles();
      unsubAlerts();
    };
  }, [lineId, debounceMs]);
}
