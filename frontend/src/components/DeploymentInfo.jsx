import React from 'react';
import { Cloud, Cpu, Database, Radio } from 'lucide-react';

export function DeploymentInfo({ health }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="card">
        <div className="card-header">
          <div className="card-title">
            <Radio size={19} style={{ color: 'var(--accent)' }} />
            <span>Near-Real-Time Audio Pipeline & Technical Limitations</span>
          </div>
        </div>
        <div className="card-body">
          <div className="info-grid">
            <div className="doc-block">
              <h4><Cpu size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />Chunked PCM Streaming Architecture</h4>
              <ul>
                <li>Browser captures 16-bit mono PCM via Web Audio API <code>AudioWorklet</code> (with noise suppression &amp; echo cancellation).</li>
                <li>Server validates byte alignment, resamples to 16 kHz if required, and trims extended silence while keeping a 0.35s pre-roll.</li>
                <li>Active speech runs progressive partial Faster-Whisper passes every ~1.2s; finalized segments commit on pauses (~1.1s) with word-overlap deduplication.</li>
              </ul>
            </div>

            <div className="doc-block">
              <h4>Near-Real-Time Whisper Limitations</h4>
              <ul>
                <li><strong>Sentence-level refinement:</strong> Whisper is an encoder-decoder attention model, not a pure frame-by-frame transducer; partial words can adjust slightly once full context arrives.</li>
                <li><strong>Mixed-language accuracy:</strong> <code>small</code> or <code>medium</code> models handle Hindi + English code-switching far better than <code>tiny</code>, at higher CPU/RAM cost.</li>
                <li><strong>CPU latency:</strong> On CPU-only hosts, inference takes ~0.5–1.8s per utterance window depending on available vCPU cores.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-title">
            <Cloud size={19} style={{ color: 'var(--accent)' }} />
            <span>Production Deployment & Hosting Requirements</span>
          </div>
        </div>
        <div className="card-body">
          <div className="info-grid">
            <div className="doc-block">
              <h4><Database size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />Live Backend Health Snapshot</h4>
              <ul>
                <li><strong>Status:</strong> {health?.status || 'unreachable'}</li>
                <li><strong>MySQL Database:</strong> {health?.database || 'unknown'}</li>
                <li><strong>Whisper Model Size:</strong> {health?.whisper_model_size || 'small'}</li>
                <li><strong>Model Loaded in Memory:</strong> {health?.whisper_loaded ? 'Yes' : 'Lazy-loaded on first recording'}</li>
                <li><strong>Active WebSockets:</strong> {health?.active_ws_connections ?? 0}</li>
              </ul>
            </div>

            <div className="doc-block">
              <h4>Cloud Hosting Sizing Reality</h4>
              <ul>
                <li><strong>Frontend (Vercel):</strong> Free tier works seamlessly with <code>VITE_API_BASE_URL</code> and <code>VITE_WS_BASE_URL</code> (<code>wss://</code>).</li>
                <li><strong>Backend (Render / Railway):</strong> Free 512 MB RAM tiers are insufficient for Faster-Whisper <code>small</code> (~1–1.5 GB RAM during inference). Use at least <strong>2 GB RAM / 1+ vCPU</strong> (e.g., Railway Pro/Hobby or Render Standard) or switch to <code>tiny</code> for low-memory testing.</li>
                <li><strong>Database (Hosted MySQL):</strong> Aiven / Railway MySQL / PlanetScale with <code>DATABASE_URL</code>.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
