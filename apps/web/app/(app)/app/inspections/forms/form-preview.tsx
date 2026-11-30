'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@fmstead/ui';
import { visibleInspectionKeys, type InspectionSection } from '@fmstead/shared';
import styles from '../inspections.module.css';
import { QuestionField, type AnswerState } from '../question-field';

/**
 * The form as it appears on a phone, in a dialog. Answers can be tried out (including show-if and the hints a rule
 * gives) but nothing is saved or sent anywhere.
 */
export function FormPreview({
  name,
  sections,
  open,
  onClose,
}: {
  name: string;
  sections: InspectionSection[];
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setAnswers({});
      element.showModal();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const visible = visibleInspectionKeys(sections, Object.values(answers));
  return (
    <dialog ref={dialog} className={styles.previewDialog} aria-label="Preview on mobile" onClose={onClose}>
      <div className={styles.previewBar}>
        <strong>{name || 'Untitled form'}</strong>
        <Button size="sm" onClick={onClose}>
          Close preview
        </Button>
      </div>
      {/* Only while it is open, so a camera opened by an asset scan question is released when it closes. */}
      {open && (
        <div className={styles.previewBody}>
          <p className="sm muted">This is how the form looks on a phone. Try the answers: nothing is saved.</p>
          {sections.map((section, s) => {
            const shown = section.items.filter((item) => visible.has(item.key));
            if (!shown.length) return null;
            return (
              <section key={s} className="stack g2" aria-label={section.title || `Section ${s + 1}`}>
                <h2 className="h3">{section.title || `Section ${s + 1}`}</h2>
                {shown.map((item) => {
                  const answer = (Object.hasOwn(answers, item.key) ? answers[item.key] : undefined) ?? {
                    key: item.key,
                    value: null,
                    number: null,
                    note: null,
                  };
                  return (
                    <QuestionField
                      key={item.key}
                      item={{ ...item, label: item.label || 'Untitled question' }}
                      answer={answer}
                      editable
                      onChange={(change) => setAnswers((all) => ({ ...all, [item.key]: { ...answer, ...change } }))}
                    />
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </dialog>
  );
}
