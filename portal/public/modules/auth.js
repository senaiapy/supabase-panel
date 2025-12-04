import { api, root, setMessage, state } from './core.js';
import { loadInstances } from './instances.js';

export function renderSetup(render) {
  root.innerHTML = `
    <div class="shell">
      <div class="card form-card">
        <div class="title">Primeiro acesso</div>
        <p class="muted">Crie o usuario mestre. Ele tambem sera usado em todas as instancias Supabase geradas.</p>
        <form id="setup-form">
          <div class="field">
            <label>Usuario</label>
            <input name="username" autocomplete="username" required placeholder="admin">
          </div>
          <div class="field">
            <label>Senha</label>
            <input name="password" type="password" autocomplete="new-password" required placeholder="********">
          </div>
          <button type="submit">Salvar e entrar</button>
        </form>
        ${state.message ? `<div class="message ${state.messageType === 'error' ? 'error' : ''}">${state.message}</div>` : ''}
      </div>
    </div>
  `;
  document.getElementById('setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      await api('/api/setup', {
        method: 'POST',
        body: JSON.stringify({
          username: form.get('username'),
          password: form.get('password')
        })
      });
      state.needsSetup = false;
      state.user = { username: form.get('username') };
      await loadInstances();
      render();
    } catch (err) {
      setMessage(err.message, 'error');
      render();
    }
  });
}

export function renderLogin(render) {
  root.innerHTML = `
    <div class="shell">
      <div class="card form-card">
        <div class="title">Entrar</div>
        <p class="muted">Use o usuario mestre configurado no primeiro acesso.</p>
        <form id="login-form">
          <div class="field">
            <label>Usuario</label>
            <input name="username" autocomplete="username" required>
          </div>
          <div class="field">
            <label>Senha</label>
            <input name="password" type="password" autocomplete="current-password" required>
          </div>
          <button type="submit">Entrar</button>
        </form>
        ${state.message ? `<div class="message ${state.messageType === 'error' ? 'error' : ''}">${state.message}</div>` : ''}
      </div>
    </div>
  `;
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({
          username: form.get('username'),
          password: form.get('password')
        })
      });
      await loadSession(render);
    } catch (err) {
      setMessage(err.message, 'error');
      render();
    }
  });
}

export async function loadSession(render) {
  try {
    const data = await api('/api/me');
    state.user = data;
    await loadInstances();
    render();
  } catch (_err) {
    state.user = null;
    render();
  }
}
