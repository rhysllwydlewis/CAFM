'use client';

import { useCallback, useRef, useState } from 'react';
import { Button } from '@fmstead/ui';
import {
  inspectionItemAnswers,
  inspectionRuleTrigger,
  isFileKind,
  isNumberKind,
  PHOTO_MEDIA_TYPES,
  type AttachmentItem,
  type InspectionItem,
} from '@fmstead/shared';
import { SignaturePad } from '@/app/(mobile)/m/signature-pad';
import { uploadFile } from '@/lib/attachment-client';
import { useCamera } from '@/lib/use-camera';
import styles from './inspections.module.css';

export type AnswerState = { key: string; value: string | null; number: number | null; note: string | null };

const ANSWER_LABELS: Record<string, string> = {
  pass: 'Pass',
  fail: 'Fail',
  yes: 'Yes',
  no: 'No',
  na: 'Not applicable',
};

/** The unit shown with a reading: the one the form names, or degrees Celsius for a temperature. */
const unitOf = (item: InspectionItem) => item.unit ?? (item.kind === 'temperature' ? '°C' : '');

/** What a rule asks for, in words, for the answer just given. Empty when no rule is set off. */
export function ruleHint(item: InspectionItem, answer: AnswerState): string {
  const trigger = inspectionRuleTrigger(item, answer);
  const rule = item.rules?.find((candidate) => candidate.when === trigger);
  const range =
    trigger === 'out_of_range'
      ? `Outside the expected range (${[item.min, item.max].map((n) => n ?? '…').join(' to ')}${unitOf(item) ? ' ' + unitOf(item) : ''}). `
      : '';
  if (!rule) return range.trim();
  const needs = [rule.requirePhoto && 'a photo', rule.requireNote && 'a note'].filter(Boolean).join(' and ');
  return (
    range +
    [
      needs && `This answer needs ${needs}.`,
      rule.raise &&
        `An action will be raised (${rule.raise.priority}${rule.raise.category ? ', ' + rule.raise.category : ''}).`,
      rule.notify && 'The people who manage inspections will be told.',
    ]
      .filter(Boolean)
      .join(' ')
  ).trim();
}

/**
 * One question of an inspection, whatever its kind: choices, a reading, a note, a date, a scanned code, photos or a
 * drawn signature. Used for carrying out an inspection and for the builder's preview on a phone. In the preview
 * (`filesPath` left out) nothing is sent anywhere.
 */
export function QuestionField({
  item,
  answer,
  files = [],
  filesPath,
  editable,
  onChange,
  onFilesChanged,
}: {
  item: InspectionItem;
  answer: AnswerState;
  files?: AttachmentItem[];
  /** Where this question's photos are kept, such as `/inspections/<id>/items/<key>/attachments`. */
  filesPath?: string;
  editable: boolean;
  onChange: (change: Partial<AnswerState>) => void;
  onFilesChanged?: () => void;
}) {
  const name = `q-${item.key}`;
  const choices = isFileKind(item.kind) || item.kind === 'text' ? [] : inspectionItemAnswers(item);
  const hint = ruleHint(item, answer);
  // What is typed in a number box, so "1." and "-" survive until the number is finished.
  const [typed, setTyped] = useState<string | null>(null);
  // A photo or note box appears once the answer given needs one (or one is already there), not before.
  const rule = item.rules?.find((candidate) => candidate.when === inspectionRuleTrigger(item, answer));
  const wantsPhoto = item.kind === 'photo' || !!rule?.requirePhoto || files.length > 0;
  const wantsNote = !!rule?.requireNote;

  return (
    <fieldset className={styles.question + ' ' + styles.plain}>
      <legend className="label">
        {item.label}
        {item.required ? '' : ' (optional)'}
      </legend>
      {item.guidance && <small className="muted">{item.guidance}</small>}

      {choices.length > 0 && (item.kind === 'pass_fail' || item.kind === 'yes_no') && (
        <div className={styles.answers}>
          {choices.map((choice) => (
            <label key={choice} className="row g2">
              <input
                type="radio"
                name={name}
                value={choice}
                checked={answer.value === choice}
                disabled={!editable}
                onChange={() => onChange({ value: choice })}
              />{' '}
              {ANSWER_LABELS[choice]}
            </label>
          ))}
        </div>
      )}
      {item.kind === 'choice' && (
        <div className={styles.answers}>
          {choices.map((choice) => (
            <label key={choice} className="row g2">
              <input
                type="radio"
                name={name}
                value={choice}
                checked={answer.value === choice}
                disabled={!editable}
                onChange={() => onChange({ value: choice })}
              />{' '}
              {choice}
            </label>
          ))}
        </div>
      )}
      {isNumberKind(item.kind) && (
        <div className="row g2">
          <input
            aria-label={item.label}
            className={styles.control}
            inputMode="decimal"
            disabled={!editable}
            value={typed ?? answer.number ?? ''}
            onChange={(event) => {
              const text = event.target.value.trim();
              setTyped(event.target.value);
              onChange({ number: text === '' || Number.isNaN(Number(text)) ? null : Number(text) });
            }}
          />
          {unitOf(item) && <span aria-hidden="true">{unitOf(item)}</span>}
        </div>
      )}
      {isNumberKind(item.kind) && (item.min !== undefined || item.max !== undefined) && (
        <small className="muted">
          Expected {item.min ?? '…'} to {item.max ?? '…'}
          {unitOf(item) ? ' ' + unitOf(item) : ''}.
        </small>
      )}
      {item.kind === 'date' && (
        <input
          type="date"
          aria-label={item.label}
          className={styles.control}
          disabled={!editable}
          value={answer.note ?? ''}
          onChange={(event) => onChange({ note: event.target.value || null })}
        />
      )}
      {item.kind === 'asset_scan' && (
        <AssetScan
          label={item.label}
          code={answer.note ?? ''}
          editable={editable}
          onCode={(note) => onChange({ note })}
        />
      )}
      {item.kind === 'signature' && (
        <SignatureField
          label={item.label}
          files={files}
          filesPath={filesPath}
          editable={editable}
          onFilesChanged={onFilesChanged}
        />
      )}
      {(item.kind === 'text' || item.kind === 'pass_fail' || item.kind === 'yes_no' || wantsNote || answer.note) &&
        item.kind !== 'date' &&
        item.kind !== 'asset_scan' &&
        item.kind !== 'signature' && (
          <textarea
            aria-label={item.kind === 'text' ? item.label : `Note for ${item.label}`}
            placeholder={
              item.kind === 'text' ? '' : item.evidenceOnFail || wantsNote ? 'Note (needed for some answers)' : 'Note'
            }
            className={styles.textarea}
            maxLength={1000}
            disabled={!editable}
            value={answer.note ?? ''}
            onChange={(event) => onChange({ note: event.target.value })}
          />
        )}
      {wantsPhoto && item.kind !== 'signature' && (
        <PhotoField
          label={item.label}
          files={files}
          filesPath={filesPath}
          editable={editable}
          onFilesChanged={onFilesChanged}
        />
      )}
      {hint && (
        <p role="status" className={'sm ' + styles.ruleHint}>
          {hint}
        </p>
      )}
    </fieldset>
  );
}

/** Whether a photo or signature can be added here: only with somewhere to keep it, and while it can be changed. */
function useFiles(filesPath: string | undefined, onFilesChanged: (() => void) | undefined) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(
    async (job: () => Promise<void>) => {
      setBusy(true);
      setError('');
      try {
        await job();
        onFilesChanged?.();
      } catch (problem) {
        setError(problem instanceof Error ? problem.message : 'Could not save the file. Try again.');
      }
      setBusy(false);
    },
    [onFilesChanged],
  );
  const remove = (id: string) =>
    run(async () => {
      const res = await fetch(`/api${filesPath}/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not remove the file. Try again.');
    });
  return { busy, error, run, remove };
}

function FileList({
  files,
  filesPath,
  editable,
  busy,
  onRemove,
}: {
  files: AttachmentItem[];
  filesPath?: string;
  editable: boolean;
  busy: boolean;
  onRemove: (id: string) => void;
}) {
  if (!filesPath || files.length === 0) return null;
  return (
    <ul className={styles.thumbs}>
      {files.map((file) => (
        <li key={file.id}>
          <img src={`/api${filesPath}/${file.id}`} alt={file.filename} className={styles.thumb} />
          {editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(file.id)}>
              Remove {file.filename}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function PhotoField({
  label,
  files,
  filesPath,
  editable,
  onFilesChanged,
}: {
  label: string;
  files: AttachmentItem[];
  filesPath?: string;
  editable: boolean;
  onFilesChanged?: () => void;
}) {
  const { busy, error, run, remove } = useFiles(filesPath, onFilesChanged);
  return (
    <div className="stack g2">
      <FileList files={files} filesPath={filesPath} editable={editable} busy={busy} onRemove={remove} />
      {editable && filesPath && (
        <label className="stack g2">
          <span className="sm">Add a photo for {label}</span>
          <input
            type="file"
            accept={PHOTO_MEDIA_TYPES.join(',')}
            capture="environment"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run(() => uploadFile(filesPath, file, true));
            }}
          />
        </label>
      )}
      {editable && !filesPath && (
        <p className="sm muted">Photos are added on the phone. Nothing is kept in the preview.</p>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

function SignatureField({
  label,
  files,
  filesPath,
  editable,
  onFilesChanged,
}: {
  label: string;
  files: AttachmentItem[];
  filesPath?: string;
  editable: boolean;
  onFilesChanged?: () => void;
}) {
  const { busy, error, run, remove } = useFiles(filesPath, onFilesChanged);
  const pad = useRef<HTMLCanvasElement | null>(null);
  const [drawn, setDrawn] = useState(false);
  const clear = () => {
    pad.current?.getContext('2d')?.clearRect(0, 0, pad.current.width, pad.current.height);
    setDrawn(false);
  };
  const keep = () =>
    run(async () => {
      const canvas = pad.current;
      if (!canvas || !filesPath) return;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not read the signature. Draw it again.');
      await uploadFile(filesPath, new File([blob], 'signature.png', { type: 'image/png' }), true);
      clear();
    });
  return (
    <div className="stack g2">
      <FileList files={files} filesPath={filesPath} editable={editable} busy={busy} onRemove={remove} />
      {editable && (
        <>
          <SignaturePad
            padRef={pad}
            onDrawn={setDrawn}
            label={`Signature for ${label}: draw with a finger or stylus`}
          />
          <div className="row g2">
            <Button size="sm" disabled={!drawn || busy || !filesPath} onClick={keep}>
              Keep signature
            </Button>
            <Button size="sm" variant="ghost" disabled={!drawn || busy} onClick={clear}>
              Clear drawing
            </Button>
          </div>
          {!filesPath && (
            <p className="sm muted">A signature is kept when the inspection is carried out, not in the preview.</p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** The code on an asset's label, typed in or read with the camera. */
function AssetScan({
  label,
  code,
  editable,
  onCode,
}: {
  label: string;
  code: string;
  editable: boolean;
  onCode: (code: string) => void;
}) {
  const [camera, setCamera] = useState(false);
  const read = useCallback(
    (value: string) => {
      setCamera(false);
      onCode(value);
    },
    [onCode],
  );
  const { video, state } = useCamera(camera, read);
  return (
    <div className="stack g2">
      {camera && (
        <video ref={video} muted playsInline aria-label="Camera view" style={{ width: '100%', borderRadius: 12 }} />
      )}
      {state === 'unsupported' && <p role="status">This browser cannot scan. Type the label code instead.</p>}
      {state === 'denied' && (
        <p role="alert">The camera is not available. Allow it in the browser, or type the code instead.</p>
      )}
      <div className="row g2">
        <input
          aria-label={`Asset code for ${label}`}
          className={styles.control}
          autoComplete="off"
          maxLength={200}
          disabled={!editable}
          value={code}
          onChange={(event) => onCode(event.target.value)}
        />
        {editable && (
          <Button size="sm" onClick={() => setCamera((on) => !on)}>
            {camera ? 'Stop camera' : 'Scan label'}
          </Button>
        )}
      </div>
    </div>
  );
}
