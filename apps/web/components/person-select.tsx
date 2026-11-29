'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { TextInput } from '@fmstead/ui';
import type { AdminUser, AdminUsersPage } from '@fmstead/shared';
import { adminRead } from '@/lib/admin-client';

/** What a picker needs of a person. */
export type PersonOption = Pick<AdminUser, 'membershipId' | 'name' | 'roleLabel'> & Partial<AdminUser>;

/**
 * Choose one person from an organisation too big to list in full: a search box that narrows the choices, and the
 * choices themselves in a normal select. It starts with the first page of people the server sent, so a small
 * organisation sees everyone straight away, and searches the server as you type.
 */
export function PersonSelect({
  id,
  name,
  initial,
  accept,
  value,
  onChange,
  required,
  selectClassName,
  placeholder = 'Choose a person',
  describe = (person) => `${person.name} (${person.roleLabel})`,
}: {
  id: string;
  /** The form field name for the chosen person's id. */
  name?: string;
  initial: PersonOption[];
  /** Leaves out people who can't be chosen here, such as yourself. */
  accept?: (person: PersonOption) => boolean;
  value?: string;
  onChange?: (id: string) => void;
  required?: boolean;
  selectClassName?: string;
  placeholder?: string;
  /** The text of each choice. */
  describe?: (person: PersonOption) => string;
}) {
  const searchId = useId();
  const statusId = useId();
  const [text, setText] = useState('');
  const [found, setFound] = useState<PersonOption[]>(initial);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const first = useRef(true);
  // Who was chosen, kept for as long as they stay chosen.
  const [picked, setPicked] = useState<PersonOption>();

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      setError('');
      try {
        const page = await adminRead<AdminUsersPage>('/admin/users', { q: text.trim(), status: 'active', limit: 25 });
        if (current) setFound(page.users);
      } catch (caught) {
        if (current) setError(caught instanceof Error ? caught.message : 'Could not search.');
      } finally {
        if (current) setSearching(false);
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  const choices = (accept ? found.filter(accept) : found).filter((person, i, all) => all.indexOf(person) === i);
  // The chosen person is kept, whatever a later search shows. A chosen person who isn't in the current results is
  // remembered from when they were chosen, so searching or clearing the box can't change who is chosen.
  const chosenId = value ?? picked?.membershipId ?? '';
  const chosen =
    choices.find((p) => p.membershipId === chosenId) ??
    (picked?.membershipId === chosenId ? picked : undefined) ??
    initial.find((p) => p.membershipId === chosenId);
  const options =
    chosen && !choices.some((p) => p.membershipId === chosen.membershipId) ? [chosen, ...choices] : choices;

  return (
    <div className="stack g2">
      <TextInput
        id={searchId}
        type="search"
        autoComplete="off"
        aria-label="Narrow the choices by name or email"
        aria-describedby={statusId}
        placeholder="Search by name or email"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <select
        id={id}
        name={name}
        className={selectClassName}
        required={required}
        value={chosenId}
        onChange={(event) => {
          const next = options.find((p) => p.membershipId === event.target.value);
          setPicked(next);
          onChange?.(event.target.value);
        }}
      >
        <option value="" disabled={required}>
          {placeholder}
        </option>
        {options.map((person) => (
          <option key={person.membershipId} value={person.membershipId}>
            {describe(person)}
          </option>
        ))}
      </select>
      <p id={statusId} aria-live="polite" className={error ? 'field-error' : 'faint sm'}>
        {error || (searching ? 'Searching…' : options.length ? '' : 'No one matches.')}
      </p>
    </div>
  );
}
