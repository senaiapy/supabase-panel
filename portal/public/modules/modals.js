import { setMessage } from './core.js';

export function closeModal() {
  const modal = document.getElementById('modal');
  if (modal) modal.classList.remove('active');
}

export function openModal(content) {
  const modal = document.getElementById('modal');
  const body = document.getElementById('modal-body');
  body.innerHTML = content;
  modal.classList.add('active');
  modal.addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });
}

export function showConfirmModal(title, message, onConfirm, confirmText = 'Confirmar', isDanger = false) {
  openModal(`
    <div class="modal-header">
      <div class="title" style="margin: 0;">${title}</div>
    </div>
    <div class="modal-content">
      <p style="margin: 0 0 20px; line-height: 1.6;">${message}</p>
      <div style="display: flex; gap: 8px; justify-content: flex-end;">
        <button class="btn-outline" id="cancel-btn">Cancelar</button>
        <button class="${isDanger ? 'btn-danger' : 'btn-primary'}" id="confirm-btn">${confirmText}</button>
      </div>
    </div>
  `);

  document.getElementById('cancel-btn').addEventListener('click', closeModal);
  document.getElementById('confirm-btn').addEventListener('click', () => {
    closeModal();
    onConfirm();
  });
}

export function showProgressModal(title, detail) {
  openModal(`
    <div class="modal-header">
      <div>
        <div class="title" style="margin: 0 0 4px;">${title}</div>
        <p class="muted" style="margin: 0;">${detail}</p>
      </div>
    </div>
    <div class="modal-content" style="text-align: center;">
      <div class="loader-wrap">
        <div class="loader"></div>
        <p class="muted small" style="margin-top: 12px;">Criando e iniciando containers...</p>
        <p class="muted small" style="font-size: 12px; max-width: 500px; margin: 8px auto 0;">
          Este processo pode levar de 2 a 5 minutos na primeira vez. O portal esta gerando configuracoes,
          criando volumes e iniciando ~12 containers (PostgreSQL, Kong, Auth, Storage, etc).
        </p>
        <div id="progress-steps" style="margin-top: 16px; text-align: left; width: 100%; max-width: 500px; margin-left: auto; margin-right: auto;">
          <div class="progress-step pending">
            <span class="step-icon">&#x25CB;</span>
            <span>Gerando arquivos de configuracao...</span>
          </div>
          <div class="progress-step pending">
            <span class="step-icon">&#x25CB;</span>
            <span>Criando volumes e redes Docker...</span>
          </div>
          <div class="progress-step pending">
            <span class="step-icon">&#x25CB;</span>
            <span>Iniciando servicos Supabase...</span>
          </div>
        </div>
      </div>
    </div>
  `);
}

export function showComposeUpdateModal() {
  openModal(`
    <div class="modal-header">
      <div>
        <div class="title" style="margin: 0 0 4px;">Atualizando docker-compose</div>
        <p class="muted" style="margin: 0;">Aplicando alteracoes e reiniciando containers</p>
      </div>
    </div>
    <div class="modal-content" style="text-align: center;">
      <div class="loader-wrap">
        <div class="loader"></div>
        <p class="muted small" style="margin-top: 12px;">Validando e reiniciando stack...</p>
        <div id="progress-steps" style="margin-top: 16px; text-align: left; width: 100%; max-width: 500px; margin-left: auto; margin-right: auto;">
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Validando e salvando compose</span></div>
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Baixando containers (docker compose down)</span></div>
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Subindo containers (docker compose up -d)</span></div>
        </div>
      </div>
    </div>
  `);
}

export function updateProgressStep(index, status) {
  const steps = document.querySelectorAll('.progress-step');
  if (!steps[index]) return;

  steps[index].classList.remove('pending', 'active', 'done');
  steps[index].classList.add(status);

  const icon = steps[index].querySelector('.step-icon');
  if (icon) {
    if (status === 'active') icon.textContent = '\u23F3'; // hourglass
    else if (status === 'done') icon.textContent = '\u2705'; // check
    else icon.textContent = '\u25CB'; // empty circle
  }
}

export function formatDockerLog(rawLog) {
  if (!rawLog) return '';
  const lines = rawLog.split('\n');
  const formatted = [];

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;
    line = line.replace(/\x1b\[[0-9;]*m/g, '');

    if (line.match(/Container .+ (Creating|Starting)$/)) continue;

    const containerMatch = line.match(/Container (supabase-[^\s]+) (.+)$/);
    if (containerMatch) {
      const [, container, status] = containerMatch;
      const shortName = container.replace(/supabase-/, '').replace(/-projeto\d*$/, '');
      if (status === 'Healthy') formatted.push(`[ok] ${shortName}: pronto`);
      else if (status === 'Error') formatted.push(`[err] ${shortName}: ERRO`);
      else if (status === 'Started') formatted.push(`[run] ${shortName}: iniciado`);
      else if (status === 'Waiting') continue;
      continue;
    }

    if (line.match(/Network .+ (Creating|Created)$/)) {
      if (line.includes('Created')) formatted.push('[net] Rede Docker criada');
      continue;
    }

    const lower = line.toLowerCase();
    if (lower.includes('unhealthy')) formatted.push(`\n[err] ERRO: ${line}\n`);
    else if (lower.includes('dependency failed')) formatted.push(`[err] ${line}`);
    else if (lower.includes('error') || lower.includes('failed')) formatted.push(`[err] ${line}`);
    else if (lower.includes('warning') || lower.includes('warn')) formatted.push(`[warn] ${line}`);
    else formatted.push(line);
  }

  return formatted.join('\n');
}

export function showProgressError(title, err) {
  const detail = err?.detail || '';
  const errorMsg = err?.message || 'Falha na criacao';

  let helpText = '';
  let troubleshootSteps = [];

  if (errorMsg.includes('vector') || detail.includes('vector')) {
    helpText = 'O container Vector falhou ao iniciar. Geralmente e problema de configuracao no vector.yml.';
    troubleshootSteps = [
      'Verifique se volumes/logs/vector.yml esta corretamente formatado',
      'Certifique-se de que as variaveis de ambiente estao definidas',
      'Remova os containers existentes: docker compose down',
      'Verifique os logs do container: docker logs supabase-vector-{instance-id}'
    ];
  } else if (errorMsg.includes('unhealthy') || detail.includes('unhealthy')) {
    helpText =
      'Um ou mais containers falharam no healthcheck. Eles podem precisar de mais tempo para iniciar ou ha um problema de configuracao.';
    troubleshootSteps = [
      'Aguarde 1-2 minutos e tente iniciar a instancia novamente',
      'Verifique se as portas estao livres',
      'Confira os logs dos containers para identificar qual servico falhou',
      'Verifique se ha espaco em disco suficiente',
      'Se o problema persistir, delete a instancia e crie novamente'
    ];
  } else if (errorMsg.includes('port') || detail.includes('port')) {
    helpText = 'Conflito de porta detectado. Outra aplicacao pode estar usando a porta.';
    troubleshootSteps = [
      'Verifique se ha outras instancias Supabase rodando',
      'Use netstat para encontrar portas em uso',
      'Tente especificar portas diferentes ao criar a instancia'
    ];
  } else if (errorMsg.includes('permission') || detail.includes('permission')) {
    helpText = 'Erro de permissao. O Docker pode nao ter acesso aos arquivos necessarios.';
    troubleshootSteps = [
      'Verifique se o usuario tem acesso a /var/run/docker.sock',
      'No Linux, adicione seu usuario ao grupo docker: sudo usermod -aG docker $USER',
      'Reinicie o Docker daemon'
    ];
  } else {
    helpText = 'Ocorreu um erro durante a criacao da instancia.';
    troubleshootSteps = [
      'Verifique se o Docker esta rodando corretamente',
      'Confira se ha espaco em disco suficiente',
      'Revise o log completo abaixo para mais detalhes',
      'Tente criar a instancia novamente com um nome diferente'
    ];
  }

  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px; color: var(--danger);">[erro] ${title}</div>
          <p class="muted" style="margin: 0;">${helpText}</p>
        </div>
        <button class="secondary" id="close-error-modal">X</button>
      </div>
    </div>
    <div class="modal-content">
      <div class="message error" style="margin-bottom: 16px;">
        <strong>Erro:</strong> ${errorMsg}
      </div>

      ${troubleshootSteps.length > 0 ? `
        <div style="margin-bottom: 16px;">
          <div class="meta-label" style="margin-bottom: 8px;">Passos para resolver:</div>
          <ol style="margin: 0; padding-left: 20px; color: var(--muted); line-height: 1.6;">
            ${troubleshootSteps.map(step => `<li style="margin-bottom: 8px;">${step}</li>`).join('')}
          </ol>
        </div>
      ` : ''}

      ${detail ? `
        <details style="margin-bottom: 16px;">
          <summary style="cursor: pointer; font-weight: 600; margin-bottom: 8px; color: var(--text);">
            Log completo do erro
          </summary>
          <pre style="
            background: rgba(0, 0, 0, 0.3);
            padding: 12px;
            border-radius: 6px;
            overflow-x: auto;
            font-size: 12px;
            line-height: 1.5;
            color: var(--muted);
            margin: 8px 0 0;
          ">${formatDockerLog(detail)}</pre>
        </details>
      ` : ''}
    </div>
  `);

  const closeBtn = document.getElementById('close-error-modal');
  if (closeBtn) {
    closeBtn.onclick = (e) => {
      e.preventDefault();
      closeModal();
    };
  }
}

export function showDeleteProgressModal(instanceName) {
  openModal(`
    <div class="modal-header">
      <div class="title" style="margin: 0 0 4px; color: var(--danger);">Removendo instancia</div>
      <p class="muted" style="margin: 0;">${instanceName}</p>
    </div>
    <div class="modal-content">
      <div class="loader-wrap" style="padding: 20px 0;">
        <div class="loader"></div>
        <p class="muted small" style="margin-top: 8px;">Limpando containers, volumes e arquivos...</p>
        <div id="delete-progress-steps" style="margin-top: 12px; text-align: left;">
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Parando containers...</span></div>
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Removendo volumes e dados...</span></div>
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Limpando arquivos de configuracao...</span></div>
          <div class="progress-step pending"><span class="step-icon">&#x25CB;</span><span>Removendo do banco de dados...</span></div>
        </div>
      </div>
    </div>
  `);

  setTimeout(() => updateProgressStep(0, 'active'), 300);
  setTimeout(() => updateProgressStep(0, 'done'), 800);
  setTimeout(() => updateProgressStep(1, 'active'), 800);
  setTimeout(() => updateProgressStep(1, 'done'), 1600);
  setTimeout(() => updateProgressStep(2, 'active'), 1600);
  setTimeout(() => updateProgressStep(2, 'done'), 2400);
  setTimeout(() => updateProgressStep(3, 'active'), 2400);
  setTimeout(() => updateProgressStep(3, 'done'), 3200);
}
