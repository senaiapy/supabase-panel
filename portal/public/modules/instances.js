import { api, badge, defaultHost, escapeHtml, root, setMessage, state } from './core.js';
import {
  closeModal,
  openModal,
  showConfirmModal,
  showDeleteProgressModal,
  showProgressModal,
  showComposeUpdateModal,
  updateProgressStep
} from './modals.js';

function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function renderDashboard(render) {
  const instancesHtml = state.instances
    .map((instance) => {
      const statusIcon = {
        running: '🟢',
        partial: '🟡',
        stopped: '🔴',
        not_created: '⚪'
      }[instance.status] || '⚪';

      const statusText = {
        running: 'Todos os containers rodando',
        partial: 'Alguns containers parados',
        stopped: 'Instância parada',
        not_created: 'Containers não criados'
      }[instance.status] || 'Status desconhecido';

      return `
      <div class="card instance-card">
        <div class="toolbar">
          <div>
            <h3>${instance.name}</h3>
            <div class="pill">${instance.instanceId}</div>
          </div>
          ${badge(instance.status)}
        </div>
        <div style="display: flex; align-items: center; gap: 8px; margin: 8px 0; padding: 8px; background: rgba(255, 255, 255, 0.02); border-radius: 6px;">
          <span style="font-size: 16px;">${statusIcon}</span>
          <span class="muted" style="font-size: 13px;">${statusText}</span>
        </div>
        <div class="instance-meta">
          <div>
            <div class="meta-label">HTTP</div>
            <div class="meta-value">${instance.baseUrl}:${instance.httpPort}</div>
          </div>
          <div>
            <div class="meta-label">HTTPS</div>
            <div class="meta-value">${instance.baseUrl}:${instance.httpsPort}</div>
          </div>
          <div>
            <div class="meta-label">Criada em</div>
            <div class="meta-value">${new Date(instance.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-bottom: 12px;">
          <button class="btn-primary" data-action="open" data-id="${instance.instanceId}" ${instance.status !== 'running' ? 'disabled title="Inicie a instância primeiro"' : ''}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 6px; vertical-align: middle;">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="9" y1="3" x2="9" y2="21"></line>
            </svg>
            Studio
          </button>
          <button class="btn-outline" data-action="logs" data-id="${instance.instanceId}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 6px; vertical-align: middle;">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
            Logs
          </button>
          <button class="btn-outline" data-action="functions" data-id="${instance.instanceId}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 6px; vertical-align: middle;">
              <polyline points="16 18 22 12 16 6"></polyline>
              <polyline points="8 6 2 12 8 18"></polyline>
            </svg>
            Functions
          </button>
        </div>
        <div style="display: flex; gap: 6px; justify-content: space-between;">
          <div style="display: flex; gap: 6px;">
            <button class="btn-action" data-action="start" data-id="${instance.instanceId}" ${instance.status === 'running' ? 'disabled' : ''} title="Iniciar">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
              </svg>
            </button>
            <button class="btn-action" data-action="restart" data-id="${instance.instanceId}" ${instance.status === 'not_created' ? 'disabled' : ''} title="Reiniciar">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="23 4 23 10 17 10"></polyline>
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
              </svg>
            </button>
            <button class="btn-action" data-action="stop" data-id="${instance.instanceId}" ${instance.status === 'stopped' || instance.status === 'not_created' ? 'disabled' : ''} title="Parar">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="6" width="4" height="12"></rect>
                <rect x="14" y="6" width="4" height="12"></rect>
              </svg>
            </button>
          </div>
          <div style="display: flex; gap: 6px;">
            <button class="btn-action" data-action="compose" data-id="${instance.instanceId}" title="Configurar">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M12 1v6m0 6v6m9.66-9.66l-5.2 3M7.54 14.66l-5.2 3m16.32 0l-5.2-3M7.54 9.34l-5.2-3"></path>
              </svg>
            </button>
            <button class="btn-action btn-action-danger" data-action="delete" data-id="${instance.instanceId}" title="Deletar">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              </svg>
            </button>
          </div>
        </div>
      </div>
    `;
    })
    .join('');

  root.innerHTML = `
    <div class="shell">
      <div class="header">
        <div class="brand">
          <span class="brand-dot"></span> Supabase
        </div>
        <div class="actions">
          <span class="pill">${state.user.username}</span>
          <button class="secondary" id="logout-btn">Sair</button>
          <button id="create-btn">Nova Instância</button>
        </div>
      </div>
      <div class="content">
        ${state.message ? `<div class="message ${state.messageType}">${state.message}</div>` : ''}
        <div style="margin-bottom: 24px;">
          <h1 style="margin: 0 0 4px; font-size: 24px; font-weight: 600;">Todas as Instâncias</h1>
          <p class="muted" style="margin: 0;">Gerencie suas instâncias Supabase</p>
        </div>
        <div class="grid">
          ${
            instancesHtml ||
            '<div class="card"><div class="title">Nenhuma instância</div><p class="muted">Crie sua primeira instância Supabase</p></div>'
          }
        </div>
      </div>
    </div>
    <div id="modal" class="modal"><div class="modal-body" id="modal-body"></div></div>
  `;

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    state.user = null;
    render();
  });

  document.getElementById('create-btn').addEventListener('click', () => showCreateModal(render));

  root.querySelector('.grid').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || target.disabled) return;

    const { action, id } = target.dataset;
    const instance = state.instances.find((i) => i.instanceId === id);

    if (action === 'open' && instance) {
      window.open(instance.apiExternalUrl, '_blank');
      return;
    }
    if (action === 'logs') {
      window.navigateToLogs(id);
      return;
    }
    if (action === 'functions') {
      window.navigateToFunctions(id);
      return;
    }
    if (action === 'compose') {
      await showComposeModal(render, id);
      return;
    }
    if (action === 'delete') {
      await deleteInstance(render, id);
      return;
    }
    if (['start', 'restart', 'stop'].includes(action)) {
      await mutateInstance(render, action, id);
      return;
    }
  });
}

export async function deleteInstance(render, id) {
  const instance = state.instances.find((item) => item.instanceId === id);
  if (!instance) return;

  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px; color: var(--danger);">⚠️ Confirmar Exclusão</div>
          <p class="muted" style="margin: 0;">Esta ação não pode ser desfeita</p>
        </div>
        <button class="secondary" id="close-delete-modal">✕</button>
      </div>
    </div>
    <div class="modal-content">
      <p style="margin-bottom: 16px;">
        Tem certeza que deseja deletar a instância <strong>"${escapeHtml(instance.name)}"</strong>?
      </p>
      <div style="background: rgba(240, 68, 56, 0.1); border: 1px solid rgba(240, 68, 56, 0.3); border-radius: 8px; padding: 16px; margin-bottom: 20px;">
        <div style="font-weight: 600; margin-bottom: 8px; color: var(--danger);">Esta ação irá:</div>
        <ul style="margin: 0; padding-left: 20px; color: var(--muted); line-height: 1.8;">
          <li>Parar e remover todos os containers</li>
          <li>Deletar os volumes e dados do banco de dados</li>
          <li>Remover os arquivos de configuração</li>
        </ul>
      </div>
      <div class="actions" style="justify-content: flex-end; gap: 12px;">
        <button type="button" class="btn-outline" id="cancel-delete">Cancelar</button>
        <button type="button" class="btn-danger" id="confirm-delete">Deletar Instância</button>
      </div>
    </div>
  `);

  document.getElementById('close-delete-modal').onclick = closeModal;
  document.getElementById('cancel-delete').onclick = closeModal;

  document.getElementById('confirm-delete').onclick = async () => {
    closeModal();
    showDeleteProgressModal(instance.name);
    try {
      await api(`/api/instances/${id}`, { method: 'DELETE' });
      closeModal();
      setMessage('Instância deletada com sucesso!', 'success');
      await loadInstances();
      render();
    } catch (err) {
      closeModal();
      setMessage(err.message, 'error');
      render();
    }
  };
}

export async function mutateInstance(render, action, id) {
  const actionMessages = {
    start: { loading: 'Iniciando containers...', success: 'Instância iniciada com sucesso!' },
    restart: { loading: 'Reiniciando containers...', success: 'Instância reiniciada com sucesso!' },
    stop: { loading: 'Parando containers...', success: 'Instância parada com sucesso!' }
  };
  const messages = actionMessages[action] || { loading: 'Processando...', success: 'Operação concluída!' };

  try {
    setMessage(messages.loading, 'info');
    render();

    const endpoint =
      action === 'start'
        ? `/api/instances/${id}/up`
        : action === 'restart'
          ? `/api/instances/${id}/restart`
          : `/api/instances/${id}/stop`;

    await api(endpoint, { method: 'POST' });
    await loadInstances();
    setMessage(messages.success, 'success');
    render();
  } catch (err) {
    const friendlyError = `Erro ao ${action === 'start' ? 'iniciar' : action === 'restart' ? 'reiniciar' : 'parar'} instância: ${err.message}`;
    setMessage(friendlyError, 'error');
    render();
  }
}

export function showDeleteProgressModalInstance(instanceName) {
  showDeleteProgressModal(instanceName);
}

export function openCreateModal(render) {
  showCreateModal(render);
}

export async function showComposeModal(render, id) {
  const instance = state.instances.find((item) => item.instanceId === id);
  if (!instance) return;

  const modalContent = `
    <div class="modal-header">
      <div class="title" style="margin: 0;">Editar docker-compose.yml</div>
    </div>
    <div class="modal-content">
      <textarea id="compose-editor" style="width: 100%; height: 400px; font-family: 'Courier New', monospace; font-size: 12px; background: rgba(0,0,0,0.2); color: var(--text); border-radius: 10px; padding: 12px;"></textarea>
      <div style="display: flex; gap: 8px; margin-top: 12px; justify-content: flex-end;">
        <button class="btn-outline" id="close-compose">Cancelar</button>
        <button class="btn-primary" id="save-compose">Salvar</button>
      </div>
    </div>
  `;

  openModal(modalContent);

  document.getElementById('close-compose').onclick = closeModal;

  const editor = document.getElementById('compose-editor');
  try {
    const data = await api(`/api/instances/${id}/compose`);
    editor.value = data.compose || '';
  } catch (err) {
    editor.value = `Erro ao carregar compose: ${err.message}`;
  }

  document.getElementById('save-compose').onclick = async () => {
    const content = editor.value;
    const saveBtn = document.getElementById('save-compose');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando...';

    try {
      showComposeUpdateModal();
      updateProgressStep(0, 'active');
      const composeRes = await api(`/api/instances/${id}/compose?restart=false`, {
        method: 'PUT',
        body: JSON.stringify({ compose: content })
      });

      updateProgressStep(0, 'done');
      updateProgressStep(1, 'active');
      await api(`/api/instances/${id}/stop`, { method: 'POST' });

      updateProgressStep(1, 'done');
      updateProgressStep(2, 'active');
      await api(`/api/instances/${id}/up`, { method: 'POST' });

      updateProgressStep(2, 'done');
      setMessage(composeRes.message || 'Compose atualizado e stack reiniciada', 'success');
      await loadInstances();
      closeModal();
      render();
    } catch (err) {
      const extra = err.detail ? ` (${err.detail})` : '';
      setMessage(`${err.message}${extra}`, 'error');
      editor.value = content;
      saveBtn.disabled = false;
      saveBtn.textContent = 'Salvar';
      closeModal();
    }
  };
}

export function showCreateModal(render) {
  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px;">Nova Instância</div>
          <p class="muted" style="margin: 0;">Configure sua nova instância Supabase</p>
        </div>
        <button class="secondary" id="close-modal">✕</button>
      </div>
    </div>
    <div class="modal-content">
      <form id="create-form">
        <div class="field">
          <label>Nome da Instância</label>
          <input id="instance-name" name="name" placeholder="Meu Projeto" required>
          <small class="muted">Um nome amigável para sua instância</small>
        </div>

        <div class="field">
          <label>Host Base</label>
          <input name="host" value="${defaultHost}" placeholder="http://localhost">
          <small class="muted">URL base sem a porta</small>
        </div>

        <div class="field">
          <label>Porta HTTP</label>
          <input name="httpPort" placeholder="8000" type="number" value="8000">
        </div>

        <details style="margin-top: 20px; border-top: 1px solid var(--border); padding-top: 20px;">
          <summary style="cursor: pointer; font-weight: 600; margin-bottom: 16px; color: var(--text); list-style: none; display: flex; align-items: center; gap: 8px;">
            <span style="transition: transform 0.2s;">▶</span> Configurações Avançadas
          </summary>

          <div class="field">
            <label>JWT Secret</label>
            <input id="jwt-secret" name="jwtSecret" placeholder="Deixe vazio para gerar automaticamente">
            <small class="muted">
              <a href="https://supabase.com/docs/guides/self-hosting/docker#securing-your-services" target="_blank" style="color: var(--accent);">Gerar JWT Secret</a>
            </small>
          </div>

          <div class="field">
            <label>Anon Key</label>
            <input id="anon-key" name="anonKey" placeholder="Deixe vazio para gerar automaticamente">
            <small class="muted">Chave pública para acesso anônimo</small>
          </div>

          <div class="field">
            <label>Service Role Key</label>
            <input id="service-key" name="serviceKey" placeholder="Deixe vazio para gerar automaticamente">
            <small class="muted">Chave privada para operações administrativas</small>
          </div>

          <div class="field">
            <label>SMTP Host</label>
            <input name="smtpHost" placeholder="smtp.gmail.com">
          </div>

          <div class="split">
            <div class="field">
              <label>SMTP Port</label>
              <input name="smtpPort" type="number" placeholder="587">
            </div>
            <div class="field">
              <label>SMTP User</label>
              <input name="smtpUser" placeholder="seu-email@gmail.com">
            </div>
          </div>

          <div class="field">
            <label>SMTP Password</label>
            <input name="smtpPass" type="password" placeholder="sua-senha">
          </div>

          <div class="field">
            <label>Limite de Tamanho de Arquivo (Storage)</label>
            <select name="fileSizeLimit" style="padding: 8px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--text);">
              <option value="5242880">5 MB</option>
              <option value="52428800" selected>50 MB</option>
              <option value="104857600">100 MB</option>
              <option value="524288000">500 MB</option>
              <option value="1073741824">1 GB</option>
              <option value="5368709120">5 GB</option>
              <option value="10737418240">10 GB</option>
              <option value="53687091200">50 GB</option>
            </select>
            <small class="muted">Tamanho máximo permitido para upload de arquivos</small>
          </div>

          <div class="field">
            <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
              <input type="checkbox" name="disableSignup" style="width: auto;">
              Desabilitar cadastro de novos usuários
            </label>
          </div>

          <div class="field">
            <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
              <input type="checkbox" name="autoconfirmEmail" style="width: auto;" checked>
              Auto-confirmar emails
            </label>
          </div>
        </details>

        <div class="actions" style="justify-content:flex-end; margin-top: 24px; gap: 12px;">
          <button type="button" class="btn-outline" onclick="document.getElementById('close-modal').click()">Cancelar</button>
          <button type="submit" class="btn-primary">Criar Instância</button>
        </div>
      </form>
    </div>
  `);

  document.getElementById('close-modal').onclick = closeModal;

  // Make details arrow rotate when opened
  const details = document.querySelector('details');
  details.addEventListener('toggle', () => {
    const arrow = details.querySelector('span');
    if (details.open) {
      arrow.style.transform = 'rotate(90deg)';
    } else {
      arrow.style.transform = 'rotate(0deg)';
    }
  });

  document.getElementById('create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const payload = Object.fromEntries(form.entries());

    // Generate slug from name if not provided
    payload.instanceId = generateSlug(payload.name);

    // Convert checkboxes to booleans
    payload.disableSignup = form.has('disableSignup');
    payload.autoconfirmEmail = form.has('autoconfirmEmail');

    try {
      showProgressModal('Criando Instância', 'Preparando configuração e iniciando containers...');
      updateProgressStep(0, 'active');

      // Fake timer for step 1: 5 seconds
      setTimeout(() => {
        updateProgressStep(0, 'done');
        updateProgressStep(1, 'active');
      }, 5000);

      // Fake timer for step 2: 20 seconds after step 1
      setTimeout(() => {
        updateProgressStep(1, 'done');
        updateProgressStep(2, 'active');
      }, 25000);

      // This takes 2-5 minutes - wait for it to complete
      const res = await api('/api/instances', { method: 'POST', body: JSON.stringify(payload) });

      // Now that the instance is actually created, mark step 3 as done
      updateProgressStep(2, 'done');

      closeModal();
      await loadInstances();
      setMessage('Instância criada com sucesso!', 'success');
      render();
    } catch (err) {
      closeModal();
      setMessage(err.message, 'error');
      render();
    }
  });
}

export async function loadInstances() {
  try {
    const data = await api('/api/instances');
    state.instances = data.instances;
  } catch (err) {
    setMessage(err.message, 'error');
  }
}
