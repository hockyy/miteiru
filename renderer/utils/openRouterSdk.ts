// Keep the SDK and its error classes in the same on-demand chunk as the provider.
import { APICallError, RetryError } from 'ai';
import { openRouterStatusMessage } from './openRouterConstants';

export { APICallError, parsePartialJson, streamText } from 'ai';
export { createOpenRouter } from '@openrouter/ai-sdk-provider';

/**
 * What to tell the learner for OpenRouter's usual refusals; any other error keeps its own message.
 * Also unwraps a RetryError (the SDK's report once its retries run out) and an error OpenRouter sent
 * inside the stream, which arrives as a plain object like {code: 429, message}.
 */
export function describeOpenRouterError(error: unknown): Error {
  const failure = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(failure)) {
    const message = failure.statusCode === undefined ? null : openRouterStatusMessage(failure.statusCode);
    return message ? new Error(message) : failure;
  }
  if (failure instanceof Error) {
    return failure;
  }
  if (failure && typeof failure === 'object') {
    const { code, message } = failure as { code?: unknown; message?: unknown };
    const friendly = typeof code === 'number' ? openRouterStatusMessage(code) : null;
    if (friendly) return new Error(friendly);
    if (typeof message === 'string') return new Error(message);
    try {
      return new Error(JSON.stringify(failure).slice(0, 300));
    } catch {
      return new Error('OpenRouter sent an error');
    }
  }
  return new Error(String(failure));
}
