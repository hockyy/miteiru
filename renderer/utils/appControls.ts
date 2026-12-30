import {validateObject, type PropertySchema} from '../../main/mcp/protocol';
import type {AppRequest} from '../../main/mcp/appRequests';

type Field = Pick<PropertySchema, 'minimum' | 'maximum' | 'minLength' | 'maxLength'> & {
  type: 'string' | 'integer' | 'number' | 'boolean';
  enum?: string[];
  optional?: boolean;
};

export interface AppControl {
  label: string;
  args?: Record<string, Field>;
  run: (inputs: Record<string, any>) => unknown;
  /** A native decision. No MCP input can supply the answer. */
  confirm?: string | ((inputs: Record<string, any>) => string | undefined);
  /** The native handler owns this prompt (for example a file chooser or network permission). */
  nativeDecision?: 'always' | 'conditional';
  leavesPage?: boolean;
  resumesVideo?: boolean;
  /** Only a page that explicitly reports idle can offer clean shutdown. */
  idleOnly?: boolean;
}

export interface AppScope {
  scope: string;
  state: object;
  actions: Record<string, AppControl | false | null | undefined>;
  /** Give children the same modal name to include them in a dialog. */
  modal?: boolean | string;
  dirty?: string;
  playbackWarning?: string;
  idleForQuit?: boolean;
}

const dialog = (scope: AppScope) => scope.modal === true ? scope.scope : scope.modal || null;

/** Only committed React state is registered. No DOM, arbitrary IPC channels or dynamic method calls. */
export class AppControls {
  private readonly mounted = new Map<symbol, AppScope>();
  private readonly draftListeners = new Set<() => void>();
  private readonly modalListeners = new Set<() => void>();
  private running: string | null = null;
  private instance?: string;

  register(key: symbol, scope: AppScope | null) {
    const prior = this.mounted.get(key);
    // Sections can mount asynchronously inside an existing dialog. Its Stop button
    // stays reachable until a different dialog opens over it.
    const name = scope && dialog(scope);
    const opens = name && (!prior || dialog(prior) !== name)
      && ![...this.mounted.values()].some(item => dialog(item) === name);
    if (!scope || (prior && dialog(prior) !== dialog(scope))) this.mounted.delete(key);
    if (scope) this.mounted.set(key, scope);
    if (opens) this.modalListeners.forEach(listener => listener());
    // An edit can change without changing its redacted description. A
    // close decision taken before this commit must not cover the new text.
    if (prior?.dirty || scope?.dirty) this.draftListeners.forEach(listener => listener());
  }

  hasUnsavedWork() {
    for (const item of this.mounted.values()) if (item.dirty) return true;
    return false;
  }

  onDraftChange(listener: () => void) {
    this.draftListeners.add(listener);
    return () => this.draftListeners.delete(listener);
  }

  /** Cancel work at commit time if a new dialog puts its Stop button out of reach. */
  onModalOpen(listener: () => void) {
    this.modalListeners.add(listener);
    return () => { this.modalListeners.delete(listener); };
  }

  private current() {
    const scopes = [...this.mounted.values()];
    const modal = dialogOfLast(scopes);
    const unsaved = scopes.flatMap(item => item.dirty ? [item.dirty] : []);
    const idle = !modal && !unsaved.length && scopes.some(item => item.idleForQuit);
    const playbackWarning = scopes.find(item => item.playbackWarning)?.playbackWarning;
    const actions = new Map<string, AppControl>();
    for (const item of scopes) {
      if (modal && dialog(item) !== modal) continue;
      for (const [name, control] of Object.entries(item.actions)) {
        if (!control || (control.idleOnly && !idle)) continue;
        const id = `${item.scope}.${name}`;
        if (actions.has(id)) throw new Error(`More than one ${id} is open. Close one in Miteiru first.`);
        actions.set(id, control);
      }
    }
    return {modal, actions, unsaved, scopes, playbackWarning};
  }

  inspect() {
    const {modal, actions, unsaved, scopes, playbackWarning} = this.current();
    const state = Object.fromEntries(scopes.map(item => [item.scope, item.state]));
    if (!state.app) throw new Error('The window is still starting. Try inspect_app again.');
    return {
      instance: this.instance ??= crypto.randomUUID(),
      view: (state.app as {view: string}).view, modal, unsaved, running: this.running, state,
      controls: [...actions].map(([id, action]) => ({
        id, label: action.label, inputs: action.args ?? {},
        ...((typeof action.confirm === 'function' && action.nativeDecision !== 'always') || action.nativeDecision === 'conditional'
          ? {mayRequireDecision: true} : {}),
        ...(typeof action.confirm === 'string' || action.nativeDecision === 'always' || (action.leavesPage && unsaved.length) ||
          (action.resumesVideo && playbackWarning) ? {requiresDecision: true} : {})
      }))
    };
  }

  /** A transient comparison value only. A changed view or newly pending decision cancels a clean close. */
  idleWindow(): string | null {
    const {actions, scopes} = this.current();
    if (this.running || !actions.has('app.quit')) return null;
    const fields = scopes.filter(item => ['home', 'inbox', 'study', 'app'].includes(item.scope));
    return JSON.stringify(fields.map(item => item.state));
  }

  /** The older open_video route must respect the very same editors and modal boundaries. */
  canOpenVideo(ask: (message: string) => boolean, loading = false) {
    const {modal, unsaved, playbackWarning} = this.current();
    return !modal && !this.running && (!loading || !playbackWarning || ask(playbackWarning)) &&
      (!unsaved.length || ask(`Your assistant wants to open a video. Discard unsaved work?\n${unsaved.join('\n')}`));
  }

  async handle({action, expires, unsaveCount}: AppRequest, ask: (message: string) => boolean, afterCommit: () => Promise<void>) {
    if (!action && !unsaveCount) return this.inspect();
    if (this.running) throw new Error(`${this.running} is in progress. Inspect the app before continuing.`);
    const checkTime = () => {
      if (Date.now() >= expires) throw new Error('The request expired. Inspect the app before retrying.');
    };
    checkTime();
    if (unsaveCount) {
      if (this.current().modal || !ask(`Your AI assistant wants to reset ${unsaveCount} word(s) to New. Remove them from your saved words?`)) {
        throw new Error('The learner did not approve removing saved words.');
      }
      checkTime();
      return this.inspect();
    }
    if (!this.instance || action.instance !== this.instance) throw new Error('The window changed. Call inspect_app again.');
    const {actions, unsaved, playbackWarning} = this.current();
    const control = actions.get(action.id);
    if (!control) throw new Error('This control is unavailable. Call inspect_app for the current view.');
    const fields = control.args ?? {};
    const required = Object.keys(fields).filter(key => !fields[key].optional);
    const inputs = validateObject(action.inputs ?? {}, fields, required, false);
    const decision = [
      typeof control.confirm === 'function' ? control.confirm(inputs) : control.confirm,
      control.resumesVideo ? playbackWarning : null,
      control.leavesPage && unsaved.length ? `Leave this page and discard unsaved work?\n${unsaved.join('\n')}` : null,
    ].filter(Boolean).join('\n');
    this.running = action.id;
    try {
      if (decision && !ask(`Your AI assistant requests an action in Miteiru.\n\n${decision}`)) {
        throw new Error('The learner did not approve this action.');
      }
      checkTime();
      await control.run(inputs);
      await afterCommit();
    } finally {
      this.running = null;
    }
    return this.inspect();
  }
}

function dialogOfLast(scopes: AppScope[]) {
  // A child finishing an async load in an underlying dialog must not take over a newer editor.
  return [...new Set(scopes.map(dialog).filter(Boolean))].at(-1) ?? null;
}
