import { api, escapeHtml, root, state } from './core.js';

export function renderLogsView(render) {
  const instance = state.instances.find((i) => i.instanceId === state.currentInstanceId);
  if (!instance) {
    window.navigateToDashboard();
    return;
  }

  root.innerHTML = `
    <div class="shell">
      <div class="header">
        <div class="brand">
          <span class="brand-dot"></span> Supabase
        </div>
        <div class="actions">
          <button class="btn-outline" id="back-btn">← Voltar</button>
          <span class="pill">${state.user.username}</span>
          <button class="secondary" id="logout-btn">Sair</button>
        </div>
      </div>
      <div class="content">
        <div style="margin-bottom: 24px;">
          <h1 style="margin: 0 0 4px; font-size: 24px; font-weight: 600;">Logs - ${escapeHtml(instance.name)}</h1>
          <p class="muted" style="margin: 0;">Visualize os logs de cada container</p>
        </div>
        <div style="display: grid; grid-template-columns: 250px 1fr; gap: 16px; height: calc(100vh - 200px);">
          <div class="card scroll-hidden" style="padding: 16px; overflow-y: auto;">
            <div class="title" style="margin-bottom: 12px;">Containers</div>
            <div id="container-list" style="display: flex; flex-direction: column; gap: 4px;">
              <div class="muted" style="text-align: center; padding: 20px;">Carregando...</div>
            </div>
          </div>
          <div class="card" style="padding: 0; display: flex; flex-direction: column;">
            <div style="padding: 16px; border-bottom: 1px solid var(--border);">
              <div class="title" id="log-title">Selecione um container</div>
            </div>
            <div id="log-content" style="flex: 1; overflow-y: auto; padding: 16px; font-family: 'Courier New', monospace; font-size: 13px; line-height: 1.6; background: rgba(0, 0, 0, 0.2);">
              <div class="muted">Selecione um container para ver os logs</div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div id="modal" class="modal"><div class="modal-body" id="modal-body"></div></div>
  `;

  document.getElementById('back-btn').addEventListener('click', () => {
    window.navigateToDashboard();
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    state.user = null;
    render();
  });

  loadContainers(state.currentInstanceId);
}

export async function loadContainers(instanceId) {
  try {
    const data = await api(`/api/instances/${instanceId}/containers`);
    const containerList = document.getElementById('container-list');
    if (!data.containers || data.containers.length === 0) {
      containerList.innerHTML = '<div class="muted" style="text-align: center; padding: 20px;">Nenhum container encontrado</div>';
      return;
    }

    containerList.innerHTML = data.containers
      .map(
        (container) => `
      <button
        class="btn-outline"
        style="text-align: left; padding: 10px; font-size: 13px;"
        onclick="loadContainerLogs('${instanceId}', '${escapeHtml(container)}')"
      >
        ${escapeHtml(container)}
      </button>
    `
      )
      .join('');
  } catch (err) {
    const containerList = document.getElementById('container-list');
    containerList.innerHTML = `<div class="muted" style="color: var(--danger); text-align: center; padding: 20px;">Erro: ${escapeHtml(err.message)}</div>`;
  }
}

export async function loadContainerLogs(instanceId, containerName) {
  const logTitle = document.getElementById('log-title');
  const logContent = document.getElementById('log-content');

  logTitle.textContent = containerName;
  logContent.innerHTML = '<div class="muted">Carregando logs...</div>';

  try {
    const data = await api(`/api/instances/${instanceId}/containers/${encodeURIComponent(containerName)}/logs`);
    logContent.innerHTML = `<pre style="margin: 0; white-space: pre-wrap; word-wrap: break-word; color: #e0e0e0;">${escapeHtml(data.logs || 'Nenhum log disponível')}</pre>`;
    logContent.scrollTop = logContent.scrollHeight;
  } catch (err) {
    logContent.innerHTML = `<div class="muted" style="color: var(--danger);">Erro ao carregar logs: ${escapeHtml(err.message)}</div>`;
  }
}
