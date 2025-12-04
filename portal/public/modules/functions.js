import { api, escapeHtml, root, setMessage, state } from './core.js';
import { closeModal, openModal, showConfirmModal } from './modals.js';

let currentFunctionData = null;

export function renderFunctionsView(render) {
  const instance = state.instances.find((i) => i.instanceId === state.currentInstanceId);
  if (!instance) {
    window.navigateToDashboard();
    return;
  }

  root.innerHTML = `
    <div class="shell">
      <div class="header">
        <div class="brand">
          <span class="brand-dot"></span> Supabase Control Painel
        </div>
        <div class="actions">
          <button class="btn-outline" id="back-btn">← Voltar</button>
          <span class="pill">${state.user.username}</span>
          <button class="secondary" id="logout-btn">Sair</button>
        </div>
      </div>
      <div class="content">
        <div style="margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <h1 style="margin: 0 0 4px; font-size: 24px; font-weight: 600;">Edge Functions - ${escapeHtml(instance.name)}</h1>
            <p class="muted" style="margin: 0;">Gerencie suas Edge Functions</p>
          </div>
          <div style="display: flex; gap: 8px;">
            <button class="btn-outline" id="env-editor-btn">Configurar .env</button>
            <button class="btn-outline" id="new-function-btn">Nova Function</button>
            <button class="btn-primary" id="ai-function-btn">✨ Criar com IA</button>
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 250px 1fr; gap: 16px; height: calc(100vh - 220px);">
          <div class="card scroll-hidden" style="padding: 16px; overflow-y: auto;">
            <div class="title" style="margin-bottom: 12px;">Functions</div>
            <div id="function-list" style="display: flex; flex-direction: column; gap: 4px;">
              <div class="muted" style="text-align: center; padding: 20px;">Carregando...</div>
            </div>
          </div>
          <div class="card" style="padding: 0; display: flex; flex-direction: column;">
            <div style="padding: 16px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div class="title" id="function-title">Selecione uma function</div>
                <div class="muted" style="font-size: 12px; margin-top: 4px;" id="function-endpoint"></div>
              </div>
              <div style="display: flex; gap: 8px;" id="function-actions" style="display: none;">
                <button class="btn-outline" id="delete-function-btn" style="display: none;">Deletar</button>
                <button class="btn-primary" id="save-function-btn" style="display: none;">Salvar & Deploy</button>
              </div>
            </div>
            <div style="padding: 16px; border-bottom: 1px solid var(--border); background: rgba(255, 255, 255, 0.02);">
              <div class="title" style="margin: 0; font-size: 14px; font-weight: 600;">Código</div>
            </div>
            <div id="function-content" class="scroll-hidden" style="flex: 1; overflow-y: auto;">
              <div class="muted" style="padding: 40px; text-align: center;">Selecione uma function para editar</div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div id="modal" class="modal"><div class="modal-body" id="modal-body"></div></div>
  `;

  document.getElementById('back-btn').addEventListener('click', () => window.navigateToDashboard());
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    state.user = null;
    render();
  });
  document.getElementById('new-function-btn').addEventListener('click', () => showCreateFunctionModal(instance.instanceId));
  document.getElementById('ai-function-btn').addEventListener('click', () => showCreateFunctionWithAIModal(instance.instanceId));
  document.getElementById('env-editor-btn').addEventListener('click', () => showEnvEditorModal(instance.instanceId));
  document.getElementById('save-function-btn').addEventListener('click', () => saveCurrentFunction());

  loadFunctions(instance.instanceId);
}

export async function loadFunctions(instanceId) {
  try {
    const data = await api(`/api/instances/${instanceId}/functions`);
    const functionList = document.getElementById('function-list');

    if (!data.functions || data.functions.length === 0) {
      functionList.innerHTML =
        '<div class="muted" style="text-align: center; padding: 20px; font-size: 13px;">Nenhuma function criada</div>';
      return;
    }

    functionList.innerHTML = data.functions
      .map(
        (fn) => `
      <button
        class="btn-outline"
        style="text-align: left; padding: 10px; font-size: 13px;"
        onclick="loadFunction('${instanceId}', '${escapeHtml(fn.name)}')"
      >
        ${escapeHtml(fn.name)}
      </button>
    `
      )
      .join('');
  } catch (err) {
    const functionList = document.getElementById('function-list');
    functionList.innerHTML = `<div class="muted" style="color: var(--danger); text-align: center; padding: 20px; font-size: 13px;">Erro: ${escapeHtml(err.message)}</div>`;
  }
}

export async function loadFunction(instanceId, functionName) {
  try {
    const data = await api(`/api/instances/${instanceId}/functions/${encodeURIComponent(functionName)}`);
    currentFunctionData = { instanceId, functionName, code: data.code };

    const instance = state.instances.find((i) => i.instanceId === instanceId);
    const endpoint = `${instance.apiExternalUrl}/functions/v1/${functionName}`;

    document.getElementById('function-title').textContent = functionName;
    document.getElementById('function-endpoint').textContent = `Endpoint: ${endpoint}`;
    document.getElementById('save-function-btn').style.display = 'block';
    document.getElementById('delete-function-btn').style.display = 'block';

    const deleteBtn = document.getElementById('delete-function-btn');
    const newDeleteBtn = deleteBtn.cloneNode(true);
    deleteBtn.parentNode.replaceChild(newDeleteBtn, deleteBtn);
    newDeleteBtn.addEventListener('click', () => {
      showConfirmModal(
        'Deletar Function',
        `Tem certeza que deseja deletar a function <strong>"${functionName}"</strong>?<br><br>Esta ação não pode ser desfeita.`,
        () => deleteFunction(instanceId, functionName),
        'Deletar',
        true
      );
    });

    showFunctionTab();
  } catch (err) {
    setMessage(err.message, 'error');
  }
}

function showFunctionTab() {
  const content = document.getElementById('function-content');
  if (currentFunctionData) {
    content.innerHTML = `
      <textarea
        id="function-code-editor"
        class="scroll-hidden"
        style="width: 100%; height: 100%; border: none; background: rgba(0, 0, 0, 0.2); color: #e0e0e0; padding: 16px; font-family: 'Courier New', monospace; font-size: 13px; resize: none; outline: none;"
      >${escapeHtml(currentFunctionData.code)}</textarea>
    `;
  }
}

export async function loadFunctionEnv(instanceId) {
  try {
    const data = await api(`/api/instances/${instanceId}/functions/env`);
    const envContent = document.getElementById('function-env-content');
    if (envContent) {
      envContent.innerHTML = `
        <div style="margin-bottom: 12px;">
          <p class="muted" style="margin: 0 0 12px;">Configure as variáveis de ambiente para todas as Edge Functions desta instância.</p>
          <textarea
            id="env-editor"
            style="width: 100%; min-height: 400px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--border); border-radius: 8px; padding: 16px; color: #e0e0e0; font-family: 'Courier New', monospace; font-size: 13px; line-height: 1.6;"
          >${escapeHtml(data.env || '')}</textarea>
        </div>
        <button class="btn-primary" id="save-env-btn">Salvar .env</button>
      `;

      document.getElementById('save-env-btn').addEventListener('click', async () => {
        const envEditor = document.getElementById('env-editor');
        const newEnv = envEditor.value;
        const saveBtn = document.getElementById('save-env-btn');
        const originalText = saveBtn.textContent;

        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';

        try {
          await api(`/api/instances/${instanceId}/functions/env`, {
            method: 'PUT',
            body: JSON.stringify({ env: newEnv })
          });
          setMessage('.env salvo com sucesso!', 'success');
        } catch (err) {
          setMessage(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = originalText;
        }
      });
    }
  } catch (err) {
    const envContent = document.getElementById('function-env-content');
    if (envContent) {
      envContent.innerHTML = `<div class="muted" style="color: var(--danger);">Erro ao carregar .env: ${escapeHtml(err.message)}</div>`;
    }
  }
}

export async function deleteFunction(instanceId, functionName) {
  try {
    await api(`/api/instances/${instanceId}/functions/${encodeURIComponent(functionName)}`, {
      method: 'DELETE'
    });

    setMessage('Function deletada com sucesso!', 'success');
    currentFunctionData = null;
    document.getElementById('function-title').textContent = 'Selecione uma function';
    document.getElementById('function-endpoint').textContent = '';
    document.getElementById('save-function-btn').style.display = 'none';
    document.getElementById('delete-function-btn').style.display = 'none';
    document.getElementById('function-content').innerHTML =
      '<div class="muted" style="padding: 40px; text-align: center;">Selecione uma function para editar</div>';
    loadFunctions(instanceId);
  } catch (err) {
    setMessage(err.message, 'error');
  }
}

export async function showEnvEditorModal(instanceId) {
  try {
    const data = await api(`/api/instances/${instanceId}/functions/env`);

    openModal(`
      <div class="modal-header">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <div class="title" style="margin: 0 0 4px;">Configurar .env</div>
            <p class="muted" style="margin: 0;">Variáveis de ambiente para todas as Edge Functions</p>
          </div>
          <button class="btn-outline" id="close-modal">✖</button>
        </div>
      </div>
      <div class="modal-content">
        <div style="margin-bottom: 12px;">
          <p class="muted" style="margin: 0 0 12px;">Este arquivo .env está localizado em <code>functions/.env</code> e é compartilhado por todas as Edge Functions desta instância.</p>
          <textarea
            id="env-editor-modal"
            style="width: 100%; min-height: 400px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--border); border-radius: 8px; padding: 16px; color: #e0e0e0; font-family: 'Courier New', monospace; font-size: 13px; line-height: 1.6;"
          >${escapeHtml(data.env || '')}</textarea>
        </div>
        <button class="btn-primary" id="save-env-modal-btn" style="width: 100%;">Salvar .env</button>
      </div>
    `);

    document.getElementById('close-modal').addEventListener('click', closeModal);
    document.getElementById('save-env-modal-btn').addEventListener('click', async () => {
      const envEditor = document.getElementById('env-editor-modal');
      const newEnv = envEditor.value;
      const saveBtn = document.getElementById('save-env-modal-btn');
      const originalText = saveBtn.textContent;

      saveBtn.disabled = true;
      saveBtn.innerHTML =
        '<div style="display: inline-flex; align-items: center; gap: 8px;"><div class="loader" style="width: 14px; height: 14px; border-width: 2px;"></div>Salvando...</div>';

      try {
        await api(`/api/instances/${instanceId}/functions/env`, {
          method: 'PUT',
          body: JSON.stringify({ env: newEnv })
        });
        closeModal();
        setMessage('.env salvo com sucesso!', 'success');
      } catch (err) {
        setMessage(err.message, 'error');
        saveBtn.disabled = false;
        saveBtn.textContent = originalText;
      }
    });
  } catch (err) {
    setMessage(err.message, 'error');
  }
}

export async function saveCurrentFunction() {
  if (!currentFunctionData) return;
  const editor = document.getElementById('function-code-editor');
  if (!editor) return;

  const newCode = editor.value;
  const saveBtn = document.getElementById('save-function-btn');
  const originalText = saveBtn.textContent;

  saveBtn.disabled = true;
  saveBtn.innerHTML =
    '<div style="display: inline-flex; align-items: center; gap: 8px;"><div class="loader" style="width: 14px; height: 14px; border-width: 2px;"></div>Salvando...</div>';

  try {
    await api(`/api/instances/${currentFunctionData.instanceId}/functions/${encodeURIComponent(currentFunctionData.functionName)}`, {
      method: 'PUT',
      body: JSON.stringify({ code: newCode })
    });
    currentFunctionData.code = newCode;
    setMessage('Function salva e deployed com sucesso!', 'success');
  } catch (err) {
    setMessage(err.message, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalText;
  }
}

export function showCreateFunctionModal(instanceId) {
  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px;">Nova Edge Function</div>
          <p class="muted" style="margin: 0;">Crie uma nova Edge Function</p>
        </div>
        <button class="secondary" id="close-modal">✕</button>
      </div>
    </div>
    <div class="modal-content">
      <form id="create-function-form">
        <div class="field">
          <label>Nome da Function</label>
          <input name="name" required placeholder="minha-function" title="Apenas letras minúsculas, números e hífens">
        </div>
        <div class="field">
          <label>Código inicial (TypeScript)</label>
          <textarea name="code" rows="15" style="width: 100%; padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: rgba(0, 0, 0, 0.2); color: var(--text); font-family: 'Courier New', monospace; font-size: 13px;" placeholder="// index.ts
Deno.serve(async (req) => {
  return new Response('Hello from Edge Function!', {
    headers: { 'Content-Type': 'text/plain' }
  });
});"></textarea>
        </div>
        <button type="submit" class="btn-primary" style="width: 100%;">Criar Function</button>
      </form>
    </div>
  `);

  document.getElementById('close-modal').addEventListener('click', closeModal);
  document.getElementById('create-function-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const name = formData.get('name');

    // Validate function name (only lowercase letters, numbers, and hyphens)
    if (!/^[a-z0-9-]+$/.test(name)) {
      setMessage('Nome inválido. Use apenas letras minúsculas, números e hífens.', 'error');
      return;
    }

    const code = formData.get('code') || `// ${name}/index.ts\nDeno.serve(async (req) => {\n  return new Response('Hello from ${name}!', {\n    headers: { 'Content-Type': 'text/plain' }\n  });\n});`;

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<div style="display: inline-flex; align-items: center; gap: 8px;"><div class="loader" style="width: 14px; height: 14px; border-width: 2px;"></div>Criando...</div>';

    try {
      await api(`/api/instances/${instanceId}/functions`, {
        method: 'POST',
        body: JSON.stringify({ name, code })
      });

      closeModal();
      setMessage('Function criada com sucesso!', 'success');
      loadFunctions(instanceId);
    } catch (err) {
      setMessage(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });
}

export function showCreateFunctionWithAIModal(instanceId) {
  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px;">🤖 Criar Edge Function com IA</div>
          <p class="muted" style="margin: 0;">Descreva o que a function deve fazer</p>
        </div>
        <button class="secondary" id="close-modal">✖</button>
      </div>
    </div>
    <div class="modal-content">
      <form id="create-function-ai-form">
        <div class="field">
          <label>Nome da Function</label>
          <input name="name" required placeholder="minha-function" title="Apenas letras minúsculas, números e hífens">
        </div>
        <div class="field">
          <label>Descrição (o que a function deve fazer)</label>
          <textarea name="description" rows="6" required style="width: 100%; padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: rgba(255, 255, 255, 0.02); color: var(--text); font-size: 15px;" placeholder="Ex: Uma function que recebe um CEP e retorna o endereço completo usando a API do ViaCEP"></textarea>
        </div>
        <button type="submit" class="btn-primary" style="width: 100%;">Gerar com IA</button>
      </form>
    </div>
  `);

  document.getElementById('close-modal').addEventListener('click', closeModal);
  document.getElementById('create-function-ai-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const name = formData.get('name');
    const description = formData.get('description');

    if (!/^[a-z0-9-]+$/.test(name)) {
      setMessage('Nome inválido. Use apenas letras minúsculas, números e hífens.', 'error');
      return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<div style="display: inline-flex; align-items: center; gap: 8px;"><div class="loader" style="width: 14px; height: 14px; border-width: 2px;"></div>Gerando com IA...</div>';

    try {
      await api(`/api/instances/${instanceId}/functions/generate-ai`, {
        method: 'POST',
        body: JSON.stringify({ name, description })
      });

      closeModal();
      setMessage('Function gerada com IA e criada com sucesso!', 'success');
      loadFunctions(instanceId);
      loadFunction(instanceId, name);
    } catch (err) {
      if (err.message.includes('OPENAI_API_KEY') || err.message.includes('nao configurada')) {
        closeModal();
        showOpenAIKeyWarningModal();
      } else {
        setMessage(err.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    }
  });
}

export function showOpenAIKeyWarningModal() {
  openModal(`
    <div class="modal-header">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div class="title" style="margin: 0 0 4px;">⚠️ Chave OpenAI não configurada</div>
          <p class="muted" style="margin: 0;">Configure a chave para usar a geração com IA</p>
        </div>
        <button class="btn-outline" id="close-modal">✖</button>
      </div>
    </div>
    <div class="modal-content">
      <div class="message info" style="margin-bottom: 16px;">
        A funcionalidade de geração com IA requer uma chave da API da OpenAI.
      </div>
      <h3 style="margin-top: 0;">Como configurar:</h3>
      <ol style="line-height: 1.8; padding-left: 20px;">
        <li>Obtenha uma chave da API em <a href="https://platform.openai.com/api-keys" target="_blank" style="color: var(--accent);">platform.openai.com/api-keys</a></li>
        <li>Adicione a variável <code style="background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px;">OPENAI_API_KEY</code> no arquivo <code style="background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px;">.env</code> do portal</li>
        <li>Reinicie o container do portal:
          <pre style="margin: 8px 0; background: rgba(0,0,0,0.3); padding: 12px; border-radius: 6px; overflow-x: auto;">cd portal && docker compose restart</pre>
        </li>
      </ol>
      <div style="margin-top: 20px; padding: 12px; background: rgba(255,255,255,0.05); border-radius: 8px; border-left: 3px solid var(--accent);">
        <strong>💡 Dica:</strong> Você ainda pode criar functions manualmente usando o botão "Nova Function".
      </div>
      <button class="btn-primary" id="close-warning-modal" style="width: 100%; margin-top: 16px;">Entendi</button>
    </div>
  `);

  document.getElementById('close-modal').addEventListener('click', closeModal);
  document.getElementById('close-warning-modal').addEventListener('click', closeModal);
}
