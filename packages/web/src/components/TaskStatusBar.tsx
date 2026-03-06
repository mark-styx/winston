import { useState, useEffect } from 'react';

interface TaskStatusBarProps {
  taskName: string;
  onRequestNotification?: () => void;
  notifyRequested?: boolean;
}

export default function TaskStatusBar({ taskName, onRequestNotification, notifyRequested }: TaskStatusBarProps) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="task-status-bar">
      <div className="task-status-info">
        <span className="task-status-name">{taskName}</span>
        <span className="task-status-time">{formatTime(elapsed)}</span>
      </div>
      {onRequestNotification && (
        <button
          className="task-status-notify-btn"
          onClick={onRequestNotification}
          disabled={notifyRequested}
          title={notifyRequested ? 'Will notify when complete' : 'Notify when done'}
        >
          {notifyRequested ? '🔔 Notifying' : 'Notify'}
        </button>
      )}
    </div>
  );
}
