import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  History,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { TranscriptionModal } from './TranscriptionModal';

function getLanguageBadgeClass(lang) {
  const lower = (lang || '').toLowerCase();
  if (lower.includes('mixed')) return 'lang-badge';
  if (lower.startsWith('hi')) return 'lang-badge hi';
  if (lower.startsWith('en')) return 'lang-badge en';
  return 'lang-badge';
}

export function TranscriptionHistory({
  items,
  loading,
  error,
  filters,
  onFiltersChange,
  onRefresh,
  onUpdate,
  onDelete,
  compact = false,
}) {
  const [modalState, setModalState] = useState({ record: null, mode: 'view' });
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const handleConfirmDelete = async (id) => {
    setDeletingId(id);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const resetFilters = () => {
    onFiltersChange({
      search: '',
      dateFrom: '',
      dateTo: '',
      language: 'all',
    });
  };

  return (
    <section className="card">
      <div className="card-header">
        <div className="card-title">
          <History size={19} style={{ color: 'var(--accent)' }} />
          <span>{compact ? 'Recent Transcriptions' : 'Transcription History'}</span>
        </div>

        <button
          className="btn btn-secondary"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          <span>{loading ? 'Refreshing...' : 'Refresh History'}</span>
        </button>
      </div>

      <div className="card-body">
        {!compact && (
          <div className="filters-bar">
            <div style={{ position: 'relative' }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                type="text"
                className="text-input"
                style={{ width: '100%', paddingLeft: 34 }}
                placeholder="Search transcription text or language..."
                value={filters.search}
                onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
              />
            </div>

            <input
              type="date"
              className="text-input"
              aria-label="Filter from date"
              value={filters.dateFrom}
              onChange={(e) => onFiltersChange({ ...filters, dateFrom: e.target.value })}
            />

            <input
              type="date"
              className="text-input"
              aria-label="Filter to date"
              value={filters.dateTo}
              onChange={(e) => onFiltersChange({ ...filters, dateTo: e.target.value })}
            />

            <select
              className="select-input"
              aria-label="Filter by language"
              value={filters.language}
              onChange={(e) => onFiltersChange({ ...filters, language: e.target.value })}
            >
              <option value="all">All Languages</option>
              <option value="mixed">Mixed (Hindi + English)</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>

            <button className="btn btn-secondary" onClick={resetFilters}>
              Clear Filters
            </button>
          </div>
        )}

        {error && <div className="alert alert-error">{error}</div>}

        {items.length === 0 && !loading ? (
          <div
            style={{
              textAlign: 'center',
              padding: '38px 16px',
              color: 'var(--text-muted)',
              background: 'var(--bg-muted)',
              borderRadius: 'var(--radius-md)',
              border: '1px dashed var(--border-strong)',
            }}
          >
            No transcriptions found. Record speech in Live Studio or adjust your filters.
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="history-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Transcription</th>
                  <th>Language</th>
                  <th>Duration</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ color: 'var(--text-muted)', fontWeight: 600 }}>#{item.id}</td>
                    <td>
                      <div className="transcript-preview" title={item.transcription_text}>
                        {item.transcription_text}
                      </div>
                    </td>
                    <td>
                      <span className={getLanguageBadgeClass(item.detected_language)}>
                        {item.detected_language || 'Unknown'}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {Number(item.duration || 0).toFixed(1)}s
                    </td>
                    <td style={{ whiteSpace: 'nowrap', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                      {new Date(item.created_at).toLocaleString()}
                    </td>
                    <td>
                      <div className="actions-cell">
                        <button
                          className="btn btn-ghost"
                          title="View full transcription"
                          onClick={() => setModalState({ record: item, mode: 'view' })}
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          className="btn btn-ghost"
                          title="Edit transcription"
                          onClick={() => setModalState({ record: item, mode: 'edit' })}
                        >
                          <Edit3 size={16} />
                        </button>

                        {confirmDeleteId === item.id ? (
                          <>
                            <button
                              className="btn btn-ghost"
                              style={{ color: 'var(--danger)' }}
                              title="Confirm delete"
                              disabled={deletingId === item.id}
                              onClick={() => handleConfirmDelete(item.id)}
                            >
                              <Check size={16} />
                            </button>
                            <button
                              className="btn btn-ghost"
                              title="Cancel delete"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              <X size={16} />
                            </button>
                          </>
                        ) : (
                          <button
                            className="btn btn-ghost"
                            style={{ color: 'var(--danger)' }}
                            title="Delete transcription"
                            onClick={() => setConfirmDeleteId(item.id)}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <TranscriptionModal
        record={modalState.record}
        mode={modalState.mode}
        onClose={() => setModalState({ record: null, mode: 'view' })}
        onSave={onUpdate}
      />
    </section>
  );
}
