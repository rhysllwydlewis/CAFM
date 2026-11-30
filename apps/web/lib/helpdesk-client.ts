/** An error from the API that keeps the HTTP status, so callers can tell a refusal from a fault that may pass. */
export class HelpdeskError extends Error {
  constructor(
    message: string,
    readonly status: number,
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
    throw new HelpdeskError(message || errors || 'Could not save your changes. Try again.', res.status);
  }
  return data as T;
}
