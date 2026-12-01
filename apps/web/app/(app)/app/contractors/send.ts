/** Sends a change to the API and says what went wrong in words, if anything did. */
export async function send(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? (method === 'POST' ? { body: '{}' } : {}) : { body: JSON.stringify(body) }),
    });
    if (response.ok) return null;
    const data = await response.json().catch(() => null);
    const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
    return typeof message === 'string' ? message : 'Could not save. Try again.';
  } catch {
    return 'Could not save. Check your connection and try again.';
  }
}
