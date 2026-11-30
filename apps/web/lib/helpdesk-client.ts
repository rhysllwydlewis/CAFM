/** An error from the API that keeps the HTTP status, so callers can tell a refusal from a fault that may pass. */
export class HelpdeskError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The body the API answered with, for the extra detail some refusals carry (such as which answers are missing). */
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function helpdeskWrite<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
    const errors = data.errors && typeof data.errors === 'object' ? Object.values(data.errors).join(' ') : '';
    throw new HelpdeskError(message || errors || 'Could not save your changes. Try again.', res.status, data);
  }
  return data as T;
}
