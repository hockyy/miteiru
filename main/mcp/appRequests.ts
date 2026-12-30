import {ToolError} from './protocol';

export interface AppAction {
  instance: string;
  id: string;
  inputs?: Record<string, unknown>;
}

export interface AppRequest {
  ticket: number;
  expires: number;
  action?: AppAction;
  /** A separate, worker-only request from the existing set_word_levels tool. */
  unsaveCount?: number;
}

export interface AppReply {
  ticket: number;
  snapshot?: object;
  error?: string;
}

// One worker and main window per app. Never leave commands queued for a later mount.
export function createAppRequests(send: (request: AppRequest) => void, timeout = 90_000) {
  let next = 0;
  const pending = new Map<number, (reply: AppReply) => void>();
  const receive = (reply: AppReply) => pending.get(reply.ticket)?.(reply);

  const request = (action?: AppAction, unsaveCount?: number) => new Promise<object>((resolve, reject) => {
    if (pending.size >= 16) throw new ToolError('Miteiru is busy. Inspect the app again shortly.', 503);
    const ticket = ++next;
    const timer = setTimeout(() => receive({
      ticket, error: 'The window did not answer in time. Inspect the app before retrying.'
    }), timeout);
    pending.set(ticket, ({snapshot, error}) => {
      clearTimeout(timer);
      pending.delete(ticket);
      if (snapshot) resolve(snapshot);
      else reject(new ToolError(error || 'Miteiru could not use this control.', 409));
    });
    try {
      send({ticket, expires: Date.now() + timeout, action, unsaveCount});
    } catch {
      receive({ticket, error: 'The window is unavailable. Reconnect and inspect the app.'});
    }
  });
  return {request, receive};
}
