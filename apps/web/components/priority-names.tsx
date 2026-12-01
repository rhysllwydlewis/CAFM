'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { priorityName, type DisplaySettings } from '@fmstead/shared';

const PriorityNames = createContext<DisplaySettings | undefined>(undefined);

/** Lets any screen show a priority under the name the organisation has chosen for it. */
export function PriorityNamesProvider({
  display,
  children,
}: {
  display: DisplaySettings | undefined;
  children: ReactNode;
}) {
  return <PriorityNames.Provider value={display}>{children}</PriorityNames.Provider>;
}

/** The name of a priority, such as "P1 Emergency" or whatever the organisation calls it. */
export function usePriorityName(): (priority: number) => string {
  const display = useContext(PriorityNames);
  return (priority) => priorityName(display, priority);
}

/** Just the name, for a line of text. */
export function PriorityName({ priority }: { priority: number }) {
  return <>{usePriorityName()(priority)}</>;
}

/** A priority as a badge, under the organisation's own name for it. */
export function PriorityBadge({ priority }: { priority: number }) {
  const name = usePriorityName();
  return (
    <span className={'badge ' + (priority === 1 ? 'danger' : priority === 2 ? 'warning' : '')}>{name(priority)}</span>
  );
}
