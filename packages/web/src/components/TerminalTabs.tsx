import { useState, useCallback, useRef } from 'react';
import Terminal, { type TerminalHandle } from './Terminal';

interface TerminalTabsProps {
  projectDir?: string;
  isMobile?: boolean;
}

interface TabInfo {
  id: string;
  name: string;
}

let nextTabId = 1;

export default function TerminalTabs({ projectDir, isMobile }: TerminalTabsProps) {
  const [tabs, setTabs] = useState<TabInfo[]>([{ id: 'default', name: 'Terminal 1' }]);
  const [activeTab, setActiveTab] = useState('default');
  const termRefs = useRef<Record<string, TerminalHandle | null>>({});

  const addTab = useCallback(() => {
    const id = `term-${nextTabId++}`;
    const name = `Terminal ${tabs.length + 1}`;
    setTabs((prev) => [...prev, { id, name }]);
    setActiveTab(id);
  }, [tabs.length]);

  const closeTab = useCallback((id: string) => {
    setTabs((prev) => {
      const filtered = prev.filter((t) => t.id !== id);
      if (filtered.length === 0) {
        return [{ id: 'default', name: 'Terminal 1' }];
      }
      return filtered;
    });
    delete termRefs.current[id];
    if (activeTab === id) {
      setActiveTab((prev) => {
        const remaining = tabs.filter((t) => t.id !== id);
        return remaining.length > 0 ? remaining[0].id : 'default';
      });
    }
  }, [activeTab, tabs]);

  const sendKey = useCallback((data: string) => {
    termRefs.current[activeTab]?.writeInput(data);
  }, [activeTab]);

  const clearTerminal = useCallback(() => {
    termRefs.current[activeTab]?.clear();
  }, [activeTab]);

  return (
    <div className="terminal-tabs-container">
      <div className="terminal-tab-bar">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`terminal-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <span className="terminal-tab-name">{tab.name}</span>
            {tabs.length > 1 && (
              <button
                className="terminal-tab-close"
                onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
              >
                x
              </button>
            )}
          </div>
        ))}
        <button className="terminal-tab-add" onClick={addTab} title="New terminal">+</button>
      </div>
      {isMobile && (
        <div className="terminal-action-bar">
          <button onClick={() => sendKey('\t')}>Tab</button>
          <button onClick={() => sendKey('\x03')}>Ctrl+C</button>
          <button onClick={() => sendKey('\x04')}>Ctrl+D</button>
          <button onClick={() => sendKey('\x1b[A')}>&#8593;</button>
          <button onClick={clearTerminal}>Clear</button>
        </div>
      )}
      <div className="terminal-tab-content">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className="terminal-tab-pane"
            style={{ display: activeTab === tab.id ? 'block' : 'none', height: '100%' }}
          >
            <Terminal
              ref={(handle) => { termRefs.current[tab.id] = handle; }}
              sessionId={tab.id}
              projectDir={projectDir}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
