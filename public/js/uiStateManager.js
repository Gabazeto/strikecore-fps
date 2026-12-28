/**
 * Gerenciador Centralizado de Telas (UI State Manager com Pilha de Navegação).
 *
 * Resolve o bug de submenus fechando todos os menus ou travando o Pointer Lock:
 * - Apenas UMA tela ativa por vez.
 * - Pilha real de navegação: `goBack()` sempre retorna exatamente para a tela anterior.
 * - Nunca deixa a interface vazia/preta: aplica um fallback seguro se a pilha esvaziar.
 * - Integra callbacks de entrada/saída para pausar e retomar o Pointer Lock automaticamente.
 */
export class UIStateManager {
  constructor({ onChange } = {}) {
    /** @type {Map<string, { element: HTMLElement | null, onOpen?: Function, onClose?: Function, isGameplay?: boolean, keepBackdrop?: string | null }>} */
    this.screens = new Map();
    /** @type {string[]} Pilha de IDs das telas abertas (o topo é a tela atual) */
    this.stack = [];
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
  }

  /**
   * Registra uma tela no gerenciador.
   * @param {string} id - Identificador único da tela (ex: 'main-menu', 'solo-menu', 'settings').
   * @param {object} config
   * @param {HTMLElement|null} config.element - Elemento DOM raiz da tela.
   * @param {boolean} [config.isGameplay=false] - Se true, representa a partida ativa (HUD).
   * @param {string|null} [config.keepBackdrop=null] - Tela que continua visível ao fundo (opcional, ex: 'hud' atrás da pausa).
   * @param {Function} [config.onOpen] - Executado sempre que a tela se torna ativa.
   * @param {Function} [config.onClose] - Executado sempre que a tela deixa de ser ativa.
   */
  register(id, config) {
    this.screens.set(id, {
      element: config.element || null,
      isGameplay: Boolean(config.isGameplay),
      keepBackdrop: config.keepBackdrop || null,
      onOpen: config.onOpen,
      onClose: config.onClose,
    });
  }

  /** Tela atualmente visível no topo da pilha. */
  get currentScreen() {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
  }

  /** Verifica se uma determinada tela está ativa no topo. */
  isActive(id) {
    return this.currentScreen === id;
  }

  /** Verifica se existe algum menu (não-gameplay) aberto. */
  hasOpenMenu() {
    const cur = this.currentScreen;
    if (!cur) return false;
    const cfg = this.screens.get(cur);
    return Boolean(cfg && !cfg.isGameplay);
  }

  /** Aplica visibilidade no DOM garantindo que apenas a tela atual (e seu backdrop opcional) fique visível. */
  _syncVisibility(prevId, nextId) {
    const nextCfg = nextId ? this.screens.get(nextId) : null;
    const allowed = new Set();
    if (nextId) allowed.add(nextId);
    if (nextCfg?.keepBackdrop) allowed.add(nextCfg.keepBackdrop);

    for (const [id, cfg] of this.screens.entries()) {
      if (!cfg.element) continue;
      if (allowed.has(id)) {
        cfg.element.classList.remove('hidden');
      } else {
        cfg.element.classList.add('hidden');
      }
    }

    if (prevId && prevId !== nextId) {
      this.screens.get(prevId)?.onClose?.(nextId);
    }
    if (nextId && nextId !== prevId) {
      this.screens.get(nextId)?.onOpen?.(prevId);
    }

    this.onChange(nextId, prevId, [...this.stack]);
  }

  /**
   * Abre uma tela empilhando sobre a anterior.
   * @param {string} id - ID da tela registrada.
   * @param {object} [opts]
   * @param {boolean} [opts.resetStack=false] - Limpa a pilha e torna esta a tela raiz.
   * @param {boolean} [opts.replace=false] - Substitui apenas o topo atual.
   */
  openScreen(id, { resetStack = false, replace = false } = {}) {
    if (!this.screens.has(id)) {
      console.warn(`[UIStateManager] Tela não registrada: ${id}`);
      return;
    }

    const prevId = this.currentScreen;

    if (resetStack) {
      this.stack = [id];
    } else if (replace) {
      if (this.stack.length > 0) this.stack[this.stack.length - 1] = id;
      else this.stack.push(id);
    } else {
      // Evita duplicar a mesma tela consecutivamente no topo
      if (prevId === id) {
        this._syncVisibility(prevId, id);
        return;
      }
      // Se a tela já está na pilha, corta até ela para evitar loops de navegação
      const existingIdx = this.stack.indexOf(id);
      if (existingIdx !== -1) {
        this.stack = this.stack.slice(0, existingIdx + 1);
      } else {
        this.stack.push(id);
      }
    }

    this._syncVisibility(prevId, id);
  }

  /**
   * Volta exatamente para a tela anterior da pilha.
   * Se a pilha ficaria vazia, abre o `fallbackScreen` (nunca deixa a tela preta/travada).
   * @param {string|null} [fallbackScreen='main-menu']
   * @returns {string|null} Nova tela ativa.
   */
  goBack(fallbackScreen = 'main-menu') {
    const prevId = this.currentScreen;
    if (this.stack.length > 1) {
      this.stack.pop();
      const nextId = this.currentScreen;
      this._syncVisibility(prevId, nextId);
      return nextId;
    }

    // Impede ficar sem nenhuma tela ativa caso o usuário aperte Voltar/ESC na raiz
    if (fallbackScreen && this.screens.has(fallbackScreen)) {
      this.stack = [fallbackScreen];
      this._syncVisibility(prevId, fallbackScreen);
      return fallbackScreen;
    }

    return prevId;
  }

  /**
   * Fecha todas as telas registradas e limpa a pilha.
   */
  closeAll() {
    const prevId = this.currentScreen;
    this.stack = [];
    for (const cfg of this.screens.values()) {
      cfg.element?.classList.add('hidden');
    }
    if (prevId) {
      this.screens.get(prevId)?.onClose?.(null);
    }
    this.onChange(null, prevId, []);
  }
}
