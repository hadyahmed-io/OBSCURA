import { useState, type FormEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import {
  createNoteSchema,
  EPISTEMIC_LABELS,
  type CreateNoteInput,
  type EpistemicLabel,
  type InvestigationDetail,
  type InvestigationNoteRecord,
} from '@obscura/shared';
import {
  Button,
  EpistemicBadge,
  epistemicLabel,
  Field,
  Input,
  Panel,
  Select,
  Textarea,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { formatRelativeTime } from '../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../lib/validation.js';
import { useToastStore } from '../stores/ui-store.js';
import { useUndoStore } from '../stores/undo-store.js';

const KIND_OPTIONS = EPISTEMIC_LABELS.map((value) => ({ value, label: epistemicLabel(value) }));

const contentOf = (note: InvestigationNoteRecord): CreateNoteInput => ({
  title: note.title,
  content: note.content,
  epistemicLabel: note.epistemicLabel,
});

export function CaseNotes({
  detail,
  onChanged,
}: {
  detail: InvestigationDetail;
  onChanged: () => Promise<void>;
}) {
  const pushToast = useToastStore((s) => s.push);
  const pushUndo = useUndoStore((s) => s.push);
  const [editing, setEditing] = useState<InvestigationNoteRecord | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [kind, setKind] = useState<EpistemicLabel>('observation');
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [saving, setSaving] = useState(false);
  const caseId = detail.id;

  const fill = (note: InvestigationNoteRecord | null) => {
    setEditing(note);
    setTitle(note?.title ?? '');
    setContent(note?.content ?? '');
    setKind(note?.epistemicLabel ?? 'observation');
    setErrors({});
  };

  const failed = (what: string, err: unknown) =>
    pushToast({
      tone: 'danger',
      title: what,
      description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
    });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = createNoteSchema.safeParse({ title, content, epistemicLabel: kind });
    if (!parsed.success) {
      const next = extractZodFieldErrors(parsed);
      setErrors(next);
      document.getElementById(next.title ? 'note-title' : 'note-content')?.focus();
      return;
    }
    const after = parsed.data;
    setSaving(true);
    try {
      if (editing) {
        const { id } = editing;
        const before = contentOf(editing);
        await api.investigations.updateNote(caseId, id, after);
        pushUndo({
          label: `Change to note “${after.title}”`,
          undo: async () => void (await api.investigations.updateNote(caseId, id, before)),
          redo: async () => void (await api.investigations.updateNote(caseId, id, after)),
        });
      } else {
        await api.investigations.createNote(caseId, after);
      }
      pushToast({ tone: 'success', title: editing ? 'Note changed' : 'Note added' });
      fill(null);
      await onChanged();
    } catch (err) {
      failed('The note was not saved', err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (note: InvestigationNoteRecord) => {
    try {
      await api.investigations.deleteNote(caseId, note.id);
      let id = note.id;
      pushUndo({
        label: `Deleting note “${note.title}”`,
        undo: async () => {
          id = (await api.investigations.createNote(caseId, contentOf(note))).id;
        },
        redo: async () => void (await api.investigations.deleteNote(caseId, id)),
      });
      if (editing?.id === note.id) fill(null);
      pushToast({ tone: 'success', title: 'Note deleted', description: 'Undo brings it back.' });
      await onChanged();
    } catch (err) {
      failed('The note was not deleted', err);
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Panel title={editing ? 'Change note' : 'Add a note'}>
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-4">
          <Field label="Title" htmlFor="note-title" error={errors.title}>
            <Input
              id="note-title"
              value={title}
              invalid={Boolean(errors.title)}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field
            label="How sure is this?"
            htmlFor="note-kind"
            hint="Keeps what you know apart from what you think."
          >
            <Select
              id="note-kind"
              aria-label="How sure is this?"
              value={kind}
              options={KIND_OPTIONS}
              onChange={(val) => setKind(val as EpistemicLabel)}
            />
          </Field>
          <Field label="Note" htmlFor="note-content" error={errors.content}>
            <Textarea
              id="note-content"
              value={content}
              invalid={Boolean(errors.content)}
              onChange={(e) => setContent(e.target.value)}
              rows={7}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="sm" loading={saving}>
              {editing ? 'Save changes' : 'Add note'}
            </Button>
            {editing && (
              <Button variant="ghost" size="sm" onClick={() => fill(null)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </Panel>

      {detail.notes.length === 0 ? (
        <p className="py-4 text-sm text-soft">
          There are no notes yet. Use them for observations, open questions and things to check.
        </p>
      ) : (
        <Panel noPadding>
          <ul>
            {detail.notes.map((note) => (
              <li key={note.id} className="border-t border-line px-4 py-4 first:border-t-0 sm:px-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 dir="auto" className="text-sm font-semibold">
                      {note.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-soft">
                      {note.authorName}, {formatRelativeTime(note.updatedAt)}
                    </p>
                  </div>
                  <EpistemicBadge category={note.epistemicLabel} />
                  <div className="-mt-1 flex">
                    <Button
                      variant="ghost"
                      size="xs"
                      className="w-8 px-0"
                      aria-label={`Change note ${note.title}`}
                      onClick={() => {
                        fill(note);
                        document.getElementById('note-title')?.focus();
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="w-8 px-0"
                      aria-label={`Delete note ${note.title}`}
                      onClick={() => void remove(note)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <p dir="auto" className="mt-2 max-w-[75ch] text-sm whitespace-pre-wrap">
                  {note.content}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
