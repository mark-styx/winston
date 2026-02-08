import { useState, useEffect, useRef, useCallback } from 'react';

interface ProjectSwitcherProps {
  currentDir?: string;
  onSwitch: (dir: string) => void;
}

interface RecentProject {
  directory: string;
  lastAccessed: number;
}

export default function ProjectSwitcher({ currentDir, onSwitch }: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<RecentProject[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    fetch('/api/projects/recent')
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setProjects(data))
      .catch(() => {});
  }, [open]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const displayName = currentDir ? currentDir.split('/').pop() : 'No project';

  const handleSelect = useCallback((dir: string) => {
    setOpen(false);
    if (dir !== currentDir) {
      // Update project on server, then notify parent
      fetch('/api/config/project', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: dir }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.success) onSwitch(dir);
        })
        .catch(() => {});
    }
  }, [currentDir, onSwitch]);

  return (
    <div className="project-switcher" ref={dropdownRef}>
      <button className="project-switcher-btn" onClick={() => setOpen((v) => !v)}>
        <span className="project-switcher-name">{displayName}</span>
        <span className="project-switcher-arrow">{open ? '\u25B4' : '\u25BE'}</span>
      </button>
      {open && (
        <div className="project-switcher-dropdown">
          {projects.length === 0 && (
            <div className="project-switcher-empty">No recent projects</div>
          )}
          {projects.map((p) => {
            const name = p.directory.split('/').pop();
            const isActive = p.directory === currentDir;
            return (
              <div
                key={p.directory}
                className={`project-switcher-item ${isActive ? 'active' : ''}`}
                onClick={() => handleSelect(p.directory)}
              >
                <span className="project-switcher-item-name">{name}</span>
                <span className="project-switcher-item-path">{p.directory}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
