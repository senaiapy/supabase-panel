// =============================================================================
// CORE MODULE - State, API, and Utilities
// =============================================================================

// Application State
export const state = {
  needsSetup: null,
  user: null,
  instances: [],
  message: null,
  messageType: 'info',
  loading: false,
  currentView: 'dashboard', // dashboard, logs, functions
  currentInstanceId: null
};

// DOM Elements
export const root = document.getElementById('app');
export const defaultHost = window.location.origin.split(':').slice(0, 2).join(':') || 'http://localhost';

// API Client
export async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    ...options
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const error = data.error || 'Erro ao processar a solicitacao.';
    const err = new Error(error);
    if (data.stderr || data.detail) err.detail = data.stderr || data.detail;
    throw err;
  }
  return res.json();
}

// Utility Functions
export function badge(status) {
  const label = {
    running: 'Ativa',
    partial: 'Parcial',
    stopped: 'Parada',
    not_created: 'Sem containers'
  }[status] || status;
  return `<span class="badge ${status}">${label}</span>`;
}

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Message Management
export function setMessage(msg, type = 'info') {
  state.message = msg;
  state.messageType = type;
  if (!msg) return;
  // Don't auto-close error messages - user needs to read them
  if (type === 'error') return;

  // Import render dynamically to avoid circular dependency
  setTimeout(async () => {
    state.message = null;
    const { render } = await import('../app.js');
    render();
  }, 6000);
}
