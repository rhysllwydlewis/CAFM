/** Posts to the API from a browser form. Returns a message if it failed, or null. */
export async function send(path: string, body?: unknown, method = 'POST'): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    return 'Could not save. Check your connection and try again.';
  }
  if (response.ok) return null;
  const data = await response.json().catch(() => null);
  return typeof data?.message === 'string' ? data.message : 'Could not save. Try again.';
}
