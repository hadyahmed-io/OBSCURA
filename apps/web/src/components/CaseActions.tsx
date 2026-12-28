import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Copy, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { Button, ConfirmDialog, ContextMenu } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';
import { InvestigationFormModal } from './InvestigationFormModal.js';

interface CaseActions {
  busy: boolean;
  edit: (item: InvestigationSummary) => void;
  /** The "More" button for one case. */
  menu: (item: InvestigationSummary, options?: { includeEdit?: boolean }) => ReactNode;
  /** Must be rendered once on the page. */
  dialogs: ReactNode;
}

/** Edit, copy, archive and delete a case. Shared by the case list and the case page. */
export function useCaseActions({
  onChanged,
  onDeleted,
}: {
  onChanged: () => void;
  onDeleted: () => void;
}): CaseActions {
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<InvestigationSummary | null>(null);
  const [deleting, setDeleting] = useState<InvestigationSummary | null>(null);
  const [open, setOpen] = useState<{
    item: InvestigationSummary;
    includeEdit: boolean;
    x: number;
    y: number;
  } | null>(null);

  const run = async (failed: string, work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: failed,
        description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleArchive = (item: InvestigationSummary) =>
    run('The case could not be moved', async () => {
      if (item.status === 'archived') {
        await api.investigations.reopen(item.id);
        pushToast({ tone: 'success', title: 'Case reopened', description: item.title });
      } else {
        await api.investigations.archive(item.id);
        pushToast({ tone: 'success', title: 'Case archived', description: item.title });
      }
      onChanged();
    });

  const copy = (item: InvestigationSummary) =>
    run('The case could not be copied', async () => {
      const copied = await api.investigations.duplicate(item.id, { includeNotes: true });
      pushToast({ tone: 'success', title: 'Case copied', description: copied.title });
      navigate(`/investigations/${copied.id}`);
    });

  const remove = (item: InvestigationSummary, typed: string) =>
    run('The case was not deleted', async () => {
      await api.investigations.remove(item.id, typed);
      if (useUiStore.getState().activeInvestigationContext?.id === item.id) {
        useUiStore.getState().setActiveInvestigationContext(null);
      }
      setDeleting(null);
      pushToast({ tone: 'success', title: 'Case deleted', description: item.title });
      onDeleted();
    });

  const archived = open?.item.status === 'archived';

  return {
    busy,
    edit: setEditing,
    menu: (item, options) => (
      <Button
        size="xs"
        variant="ghost"
        className="w-8 px-0"
        aria-haspopup="menu"
        aria-label={`More for ${item.title}`}
        title="More"
        disabled={busy}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setOpen({
            item,
            includeEdit: options?.includeEdit ?? true,
            x: rect.right - 224,
            y: rect.bottom + 4,
          });
        }}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>
    ),
    dialogs: (
      <>
        {open && (
          <ContextMenu
            open
            x={open.x}
            y={open.y}
            onClose={() => setOpen(null)}
            items={[
              ...(open.includeEdit
                ? [
                    {
                      id: 'edit',
                      label: 'Edit details',
                      icon: <Pencil className="h-4 w-4" />,
                      onSelect: () => setEditing(open.item),
                    },
                  ]
                : []),
              {
                id: 'copy',
                label: 'Copy case',
                icon: <Copy className="h-4 w-4" />,
                onSelect: () => void copy(open.item),
              },
              {
                id: 'archive',
                label: archived ? 'Reopen case' : 'Archive case',
                icon: archived ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                ),
                onSelect: () => void toggleArchive(open.item),
              },
              {
                id: 'delete',
                label: 'Delete case',
                icon: <Trash2 className="h-4 w-4" />,
                tone: 'danger' as const,
                dividerBefore: true,
                onSelect: () => setDeleting(open.item),
              },
            ]}
          />
        )}
        <InvestigationFormModal
          open={Boolean(editing)}
          onClose={() => setEditing(null)}
          existing={editing}
          onSaved={onChanged}
        />
        <ConfirmDialog
          open={Boolean(deleting)}
          onClose={() => setDeleting(null)}
          onConfirm={(typed) => {
            if (deleting && typed) return remove(deleting, typed);
          }}
          loading={busy}
          title="Delete this case?"
          description="The case and everything in it are deleted for good: evidence files, people, events, theories and notes. This cannot be undone. Download a backup first if you may need it again."
          confirmLabel="Delete case"
          requireTypedMatch={deleting?.title}
        />
      </>
    ),
  };
}
