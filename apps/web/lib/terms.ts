import 'server-only';
import { cache } from 'react';
import { priorityName, type DisplaySettings } from '@fmstead/shared';
import { apiGet } from './api';

/** The organisation's own words, once per request. Without them (a failed read) the standard words apply. */
export const displayTerms = cache(async (): Promise<DisplaySettings | undefined> => {
  const response = await apiGet('/display');
  return response.ok ? ((await response.json()) as DisplaySettings) : undefined;
});

/** The names of priority 1 to 4, as the organisation has set them, for a server component. */
export async function priorityNames(): Promise<Record<number, string>> {
  const display = await displayTerms();
  return Object.fromEntries([1, 2, 3, 4].map((priority) => [priority, priorityName(display, priority)]));
}
