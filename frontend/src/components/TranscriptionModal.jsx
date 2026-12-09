import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export function TranscriptionModal({ record, mode, onClose, onSave }) {
  const [text, setText] = useState('');
  const [language, setLanguage] = useState('unknown');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (record) {
      setText(record.transcription_text || '');
      setLanguage(record.detected_language || 'unknown');
      setError('');
    }
  }, [record]);

  if (!record) return null;

  const isEdit = mode === 'edit';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!text.trim()) {
      setError('Transcription text cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(record.id, {
        transcription_text: text.trim(),
        detected_language: language.trim() || 'unknown',
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update transcription.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>
            {isEdit ? `Edit Transcription #${record.id}` : `Transcription #${record.id}`}
          </h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="alert alert-error">{error}</div>}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              <span>Created: {new Date(record.created_at).toLocaleString()}</span>
              <span>Updated: {new Date(record.updated_at).toLocaleString()}</span>
              <span>Duration: {Number(record.duration || 0).toFixed(1)}s</span>
            </div>

            {isEdit ? (
              <>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.85rem', fontWeight: 600 }}>
                  Detected Language
                  <input
                    className="text-input"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    maxLength={64}
                  />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.85rem', fontWeight: 600 }}>
                  Transcription Text
                  <textarea
                    className="textarea-input"
                    rows={7}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <div>
                  <span className="lang-badge">Language: {record.detected_language}</span>
                </div>
                <div
                  style={{
                    background: 'var(--bg-muted)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 16,
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.75,
                    maxHeight: 340,
                    overflowY: 'auto',
                  }}
                >
                  {record.transcription_text}
                </div>
              </>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Close
            </button>
            {isEdit && (
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
