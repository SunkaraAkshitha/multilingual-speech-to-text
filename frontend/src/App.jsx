import React, { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import {
  deleteTranscription,
  fetchHealth,
  fetchTranscriptions,
  updateTranscription,
} from './api/client';
import { DeploymentInfo } from './components/DeploymentInfo';
import { LiveRecorder } from './components/LiveRecorder';
import { Sidebar } from './components/Sidebar';
import { StatsCards } from './components/StatsCards';
import { TranscriptionHistory } from './components/TranscriptionHistory';

export default function App() {
  const [activeTab, setActiveTab] = useState('studio');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState(null);

  const [historyData, setHistoryData] = useState({
    items: [],
    filtered_count: 0,
    total_count: 0,
    today_count: 0,
    total_duration: 0,
  });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    dateFrom: '',
    dateTo: '',
    language: 'all',
  });

  const loadHealth = useCallback(async () => {
    try {
      const data = await fetchHealth();
      setHealth(data);
    } catch {
      setHealth({ status: 'offline', database: 'unreachable' });
    }
  }, []);

  const loadHistory = useCallback(async (activeFilters) => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const data = await fetchTranscriptions(activeFilters);
      setHistoryData(data);
    } catch (err) {
      setHistoryError(err.message || 'Unable to load transcription history.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
    const interval = setInterval(loadHealth, 25000);
    return () => clearInterval(interval);
  }, [loadHealth]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadHistory(filters);
    }, 200);
    return () => clearTimeout(timer);
  }, [filters, loadHistory]);

  const handleUpdate = async (id, payload) => {
    await updateTranscription(id, payload);
    await loadHistory(filters);
  };

  const handleDelete = async (id) => {
    await deleteTranscription(id);
    await loadHistory(filters);
  };

  const pageMeta = {
    studio: {
      title: 'Live Speech-to-Text Studio',
      subtitle: 'Real-time multilingual transcription (English, Hindi & Hinglish code-switching)',
    },
    history: {
      title: 'Transcription History',
      subtitle: 'Search, filter by date, inspect, edit, and manage saved MySQL records',
    },
    architecture: {
      title: 'System Architecture & Deployment',
      subtitle: 'Faster-Whisper streaming pipeline, limitations, and Vercel / Render / MySQL guide',
    },
  }[activeTab];

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        health={health}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <div>
              <h1 className="page-title">{pageMeta.title}</h1>
              <p className="page-subtitle">{pageMeta.subtitle}</p>
            </div>
          </div>
        </header>

        <main className="content-container">
          <StatsCards stats={historyData} health={health} />

          {activeTab === 'studio' && (
            <>
              <LiveRecorder
                onSaved={() => {
                  loadHistory(filters);
                  loadHealth();
                }}
              />
              <TranscriptionHistory
                items={historyData.items.slice(0, 5)}
                loading={historyLoading}
                error={historyError}
                filters={filters}
                onFiltersChange={setFilters}
                onRefresh={() => loadHistory(filters)}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
                compact
              />
            </>
          )}

          {activeTab === 'history' && (
            <TranscriptionHistory
              items={historyData.items}
              loading={historyLoading}
              error={historyError}
              filters={filters}
              onFiltersChange={setFilters}
              onRefresh={() => loadHistory(filters)}
              onUpdate={handleUpdate}
              onDelete={handleDelete}
            />
          )}

          {activeTab === 'architecture' && <DeploymentInfo health={health} />}
        </main>
      </div>
    </div>
  );
}
