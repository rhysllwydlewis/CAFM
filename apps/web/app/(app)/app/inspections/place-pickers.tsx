'use client';

import { useEffect, useState } from 'react';
import { Field } from '@fmstead/ui';
import styles from './inspections.module.css';

interface Option {
  id: string;
  name: string;
}

/** The place, with the assets in it. Choosing another place reloads the assets and clears the choice. */
export function PlaceAssetFields({ idPrefix, places }: { idPrefix: string; places: Option[] }) {
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '');
  const [assets, setAssets] = useState<Option[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!placeId) return;
    const controller = new AbortController();
    setAssets([]);
    setFailed(false);
    fetch(`/api/assets?limit=100&sort=name&locationId=${encodeURIComponent(placeId)}`, { signal: controller.signal })
      .then(async (response) => {
        // Assets may not be on the plan: then there is simply nothing to pick.
        if (!response.ok) return setAssets([]);
        const body = (await response.json()) as {
          items: { id: string; number: string; name: string; locationId: string }[];
        };
        // The list includes assets in places below this one, but an inspection must be for this exact place.
        setAssets(
          body.items
            .filter((item) => item.locationId === placeId)
            .map(({ id, number, name }) => ({ id, name: `${number} ${name}` })),
        );
      })
      .catch((problem: unknown) => {
        if (!(problem instanceof DOMException && problem.name === 'AbortError')) setFailed(true);
      });
    return () => controller.abort();
  }, [placeId]);

  return (
    <>
      <Field label="Place" htmlFor={`${idPrefix}-place`}>
        <select
          id={`${idPrefix}-place`}
          name="locationId"
          className={styles.control}
          value={placeId}
          onChange={(event) => setPlaceId(event.target.value)}
          required
        >
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Asset (optional)" htmlFor={`${idPrefix}-asset`}>
        <select key={placeId} id={`${idPrefix}-asset`} name="assetId" className={styles.control} defaultValue="">
          <option value="">{failed ? 'Could not load assets' : 'Whole place'}</option>
          {assets.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

export function AssigneeField({ id, assignees }: { id: string; assignees: Option[] }) {
  return (
    <Field label="Given to (optional)" htmlFor={id}>
      <select id={id} name="assigneeId" className={styles.control} defaultValue="">
        <option value="">Anyone who can inspect</option>
        {assignees.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
