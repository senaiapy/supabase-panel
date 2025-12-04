import { api, root, setMessage, state } from './modules/core.js';
import { renderSetup, renderLogin, loadSession } from './modules/auth.js';
import { renderDashboard, loadInstances } from './modules/instances.js';
import { renderLogsView, loadContainerLogs } from './modules/logs.js';
import {
  renderFunctionsView,
  loadFunctions,
  loadFunction,
  saveCurrentFunction,
  showCreateFunctionModal,
  showCreateFunctionWithAIModal,
  showEnvEditorModal
} from './modules/functions.js';

export function render() {
  if (state.needsSetup === null) {
    root.innerHTML = '<div class="shell"><p class="muted">Carregando...</p></div>';
    return;
  }
  if (state.needsSetup) {
    renderSetup(render);
    return;
  }
  if (!state.user) {
    renderLogin(render);
    return;
  }

  if (state.currentView === 'logs') {
    renderLogsView(render);
  } else if (state.currentView === 'functions') {
    renderFunctionsView(render);
  } else {
    renderDashboard(render);
  }
}

// Navegação global usada pelos botões e templates
window.navigateToLogs = function (instanceId) {
  state.currentView = 'logs';
  state.currentInstanceId = instanceId;
  render();
};

window.navigateToFunctions = function (instanceId) {
  state.currentView = 'functions';
  state.currentInstanceId = instanceId;
  render();
};

window.navigateToDashboard = function () {
  state.currentView = 'dashboard';
  state.currentInstanceId = null;
  render();
};

// Expor helpers usados em atributos onclick renderizados
window.loadContainerLogs = loadContainerLogs;
window.loadFunction = loadFunction;
window.showCreateFunctionModal = showCreateFunctionModal;
window.showCreateFunctionWithAIModal = showCreateFunctionWithAIModal;
window.showEnvEditorModal = showEnvEditorModal;
window.saveCurrentFunction = saveCurrentFunction;

async function bootstrap() {
  try {
    const data = await api('/api/bootstrap');
    state.needsSetup = data.needsSetup;
    if (!state.needsSetup) {
      await loadSession(render);
    } else {
      render();
    }
  } catch (err) {
    setMessage(err.message, 'error');
    render();
  }
}

bootstrap();
