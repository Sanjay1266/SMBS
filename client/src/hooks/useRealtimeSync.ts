import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '../api';

export interface RealtimeChangeEvent {
  source: string;
  table: string;
  eventType: string;
  ts: number;
}

export function useRealtimeStream(enabled: boolean) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimeChangeEvent | null>(null);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    const es = new EventSource(apiUrl('/api/realtime/stream'), { withCredentials: true });

    es.addEventListener('connected', () => {
      setConnected(true);
    });

    es.addEventListener('change', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as RealtimeChangeEvent;
        setLastEvent(parsed);
      } catch {
        // ignore malformed event
      }
    });

    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [enabled]);

  return { connected, lastEvent };
}

export function useRealtimeRefresh(
  lastEvent: RealtimeChangeEvent | null,
  tables: string[],
  onRefresh: () => void
) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const tablesKey = tables.join(',');

  useEffect(() => {
    if (!lastEvent) return;
    if (!tablesKey.split(',').includes(lastEvent.table)) return;

    const timer = window.setTimeout(() => {
      onRefreshRef.current();
    }, 220);

    return () => window.clearTimeout(timer);
  }, [lastEvent, tablesKey]);
}
