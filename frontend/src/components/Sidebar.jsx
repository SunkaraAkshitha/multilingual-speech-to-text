import React from 'react';
import { AudioLines, History, LayoutDashboard, Server, X } from 'lucide-react';

export function Sidebar({ activeTab, onSelectTab, health, isOpen, onClose }) {
  const navItems = [
    { id: 'studio', label: 'Live Studio', icon: LayoutDashboard },
    { id: 'history', label: 'Transcription History', icon: History },
    { id: 'architecture', label: 'System & Deploy', icon: Server },
  ];

  const dbConnected = health?.database === 'connected';

  return (
    <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
      <div className="brand">
        <div className="brand-logo">
          <AudioLines size={22} />
        </div>
        <div style={{ flex: 1 }}>
          <div className="brand-title">LinguaScribe AI</div>
          <div className="brand-subtitle">Multilingual Speech Studio</div>
        </div>
        {isOpen && (
          <button
            className="btn btn-ghost"
            style={{ color: '#94a3b8', padding: 4 }}
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="nav-list">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => {
                onSelectTab(item.id);
                onClose();
              }}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="health-row">
          <span
            className={`dot ${
              health === null ? 'dot-amber' : dbConnected ? 'dot-green' : 'dot-red'
            }`}
          />
          <span>
            {health === null
              ? 'Checking Backend...'
              : dbConnected
              ? 'Backend & MySQL Online'
              : 'Database Disconnected'}
          </span>
        </div>
        <div style={{ color: '#94a3b8', fontSize: '0.74rem' }}>
          Model: {health?.whisper_model_size || 'small'} ({health?.whisper_loaded ? 'Loaded' : 'On-demand'})
        </div>
      </div>
    </aside>
  );
}
