const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const WS_BASE_URL = (
  import.meta.env.VITE_WS_BASE_URL ||
  API_BASE_URL.replace(/^http/, 'ws')
).replace(/\/+$/, '');

export const getWsTranscribeUrl = () => `${WS_BASE_URL}/ws/transcribe`;

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    let detail = `Request failed with status ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson?.detail) {
        detail = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail);
      }
    } catch {
      // keep fallback detail
    }
    throw new Error(detail);
  }

  return response.json();
}

export async function fetchHealth() {
  return request('/health');
}

export async function fetchTranscriptions({ search = '', dateFrom = '', dateTo = '', language = 'all' } = {}) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (dateFrom) params.set('date_from', dateFrom);
  if (dateTo) params.set('date_to', dateTo);
  if (language && language !== 'all') params.set('language', language);

  const query = params.toString();
  return request(`/api/transcriptions${query ? `?${query}` : ''}`);
}

export async function createTranscription({ transcription_text, detected_language, duration, session_id }) {
  return request('/api/transcriptions', {
    method: 'POST',
    body: JSON.stringify({
      transcription_text,
      detected_language,
      duration,
      session_id,
    }),
  });
}

export async function updateTranscription(id, payload) {
  return request(`/api/transcriptions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteTranscription(id) {
  return request(`/api/transcriptions/${id}`, {
    method: 'DELETE',
  });
}
