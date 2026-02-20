import { useEffect, useRef } from 'react';
import type { AlertNotification } from './types';

const severityColors: Record<string, string> = {
  ALERT_SEVERITY_INFO: '#3b82f6',
  ALERT_SEVERITY_WARNING: '#f59e0b',
  ALERT_SEVERITY_ERROR: '#ef4444',
  ALERT_SEVERITY_CRITICAL: '#dc2626',
  info: '#3b82f6',
  warning: '#f59e0b',
  error: '#ef4444',
  critical: '#dc2626',
};

function severityLabel(severity: string): string {
  const s = severity.replace('ALERT_SEVERITY_', '').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isCritical(severity: string): boolean {
  return severity === 'ALERT_SEVERITY_CRITICAL' || severity === 'critical';
}

interface AlertToastProps {
  alerts: AlertNotification[];
  onDismiss: (id: string) => void;
}

export default function AlertToast({ alerts, onDismiss }: AlertToastProps) {
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Auto-dismiss non-critical alerts after 8 seconds
  useEffect(() => {
    const timers = timersRef.current;
    for (const alert of alerts) {
      if (!isCritical(alert.severity) && !timers.has(alert.id)) {
        const timer = setTimeout(() => {
          timers.delete(alert.id);
          onDismiss(alert.id);
        }, 8000);
        timers.set(alert.id, timer);
      }
    }
    // Clean up timers for dismissed alerts
    for (const [id, timer] of timers) {
      if (!alerts.some((a) => a.id === id)) {
        clearTimeout(timer);
        timers.delete(id);
      }
    }
  }, [alerts, onDismiss]);

  // Cleanup all timers on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const visible = alerts.slice(0, 5);

  if (visible.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 16,
        right: 16,
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        maxWidth: 360,
      }}
    >
      {visible.map((alert) => {
        const borderColor = severityColors[alert.severity] ?? '#6b7280';
        return (
          <div
            key={alert.id}
            onClick={() => onDismiss(alert.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onDismiss(alert.id);
            }}
            style={{
              background: '#1e1e1e',
              border: '1px solid #333',
              borderLeft: `4px solid ${borderColor}`,
              borderRadius: 6,
              padding: '10px 12px',
              cursor: 'pointer',
              animation: 'fadeIn 0.2s ease-out',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: borderColor,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                {severityLabel(alert.severity)}
              </span>
              <span style={{ fontSize: 10, color: '#666', marginLeft: 'auto' }}>
                {new Date(alert.timestamp).toLocaleTimeString()}
              </span>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#e5e5e5', marginBottom: 2 }}>{alert.title}</div>
            <div style={{ fontSize: 11, color: '#aaa' }}>{alert.message}</div>
          </div>
        );
      })}
    </div>
  );
}
