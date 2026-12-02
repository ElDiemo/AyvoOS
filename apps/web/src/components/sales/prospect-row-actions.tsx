'use client';

import { IN_PROGRESS_STAGES, prospectDetailSchema, type ProspectDetail } from '@ayvo/types';
import { useRef, useState } from 'react';
import { RowActions } from '@/components/row-actions';
import { buttonClass } from '@/components/ui';
import { salesCs } from '@/i18n/cs/sales';
import { apiGet } from '@/lib/client-api';
import { ActivityDialog, TaskDialog } from './prospect-actions';
import { VisitDialog } from './visit-dialog';

type Kind = 'activity' | 'task' | 'visit';
type Contact = { id: string; label: string };
const r = salesCs.list.rowActions;
const d = salesCs.detail;

/**
 * "Přidat akci" on a row of Akvizice: the detail's own dialogs (Zapsat aktivitu, Přidat úkol,
 * Zahájit návštěvu) with their checks and writes, for exactly this prospect. The prospect's
 * contacts are read only after an action is chosen (one GET of this row, never for every row); a
 * prospect archived meanwhile gets no dialog. A confirmed write refreshes the page data in place
 * (the URL — filters, page — and the scroll stay), so the row shows the new last contact / next
 * step; a refusal keeps the dialog filled with the error. An archived row offers no write.
 */
export function ProspectRowActions({
  code,
  name,
  archived,
}: {
  code: string;
  name: string;
  archived: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Kind | null>(null);
  /** Loaded once per row and action choice; the dialogs mount only with it. */
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [offer, setOffer] = useState(false);
  const testId = `row-actions-${code}`;

  const choose = async (kind: Kind) => {
    setMessage(null);
    setOffer(false);
    setLoading(true);
    try {
      const p = await apiGet(`admin/sales/prospects/${code}`, prospectDetailSchema);
      if (p.archived) {
        setMessage({ tone: 'error', text: r.becameArchived });
        return;
      }
      setContacts(p.contacts.filter((c) => !c.retired).map((c) => ({ id: c.id, label: c.label })));
      setOpen(kind);
    } catch {
      setMessage({ tone: 'error', text: r.loadFailed });
    } finally {
      setLoading(false);
    }
  };
  const close = () => {
    setOpen(null);
    trigger.current?.focus();
  };
  const saved = (kind: Kind) => (detail: ProspectDetail) => {
    setMessage({ tone: 'ok', text: r.saved[kind](name) });
    // As on the detail: a prospect in progress left without an open task is offered its next step.
    setOffer(
      kind !== 'task' &&
        IN_PROGRESS_STAGES.includes(detail.stage) &&
        detail.openTasks.length === 0 &&
        !detail.archived,
    );
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <RowActions
        record={name}
        testId={testId}
        triggerRef={trigger}
        busy={loading}
        note={archived ? r.archived : undefined}
        actions={[
          ...(archived
            ? []
            : [
                { key: 'activity', label: r.activity, onSelect: () => void choose('activity') },
                { key: 'task', label: r.task, onSelect: () => void choose('task') },
                { key: 'visit', label: r.visit, onSelect: () => void choose('visit') },
              ]),
          { key: 'detail', label: r.detail, href: `/sales/prospects/${code}` },
        ]}
      />
      {message && (
        <div
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={
            message.tone === 'error'
              ? 'max-w-64 text-right text-xs text-red-800'
              : 'max-w-64 text-right text-xs text-emerald-800'
          }
          data-testid={`${testId}-message`}
        >
          {message.text}{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setMessage(null);
              setOffer(false);
            }}
          >
            {r.dismiss}
          </button>
        </div>
      )}
      {offer && (
        <button
          type="button"
          className={`${buttonClass.secondary} px-3 py-1 text-xs`}
          onClick={() => {
            setOffer(false);
            void choose('task');
          }}
          data-testid={`${testId}-next-step`}
        >
          {d.nextStepPlan}
        </button>
      )}
      {contacts && (
        <>
          <ActivityDialog
            code={code}
            contacts={contacts}
            open={open === 'activity'}
            onClose={close}
            onSaved={saved('activity')}
          />
          <TaskDialog
            code={code}
            contacts={contacts}
            open={open === 'task'}
            onClose={close}
            onSaved={saved('task')}
          />
          <VisitDialog
            code={code}
            contacts={contacts}
            open={open === 'visit'}
            onClose={close}
            onSaved={saved('visit')}
          />
        </>
      )}
    </div>
  );
}
