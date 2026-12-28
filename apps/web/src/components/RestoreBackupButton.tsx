import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { Button } from '@obscura/ui';
import { api } from '../api/client.js';
import { notifyDone, notifyFailed } from '../lib/notify.js';
import { useCaseStore } from '../stores/case-store.js';

/** Adds a case from a backup file. The original case, if it is still there, is not touched. */
export function RestoreBackupButton({ className }: { className?: string }) {
  const navigate = useNavigate();
  const refresh = useCaseStore((s) => s.refresh);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  const restore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      let archive: Record<string, unknown>;
      try {
        archive = JSON.parse(await file.text()) as Record<string, unknown>;
      } catch {
        throw new Error(`"${file.name}" is not an Obscura backup.`);
      }
      const restored = await api.reports.restoreBackup(archive);
      await refresh();
      navigate(`/investigations/${restored.id}`);
      notifyDone('Backup restored', `It was added as a new case: ${restored.title}`);
    } catch (err) {
      notifyFailed('The backup was not restored', err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        aria-label="Backup file"
        className="hidden"
        onChange={(e) => void restore(e)}
      />
      <Button
        size="sm"
        className={className}
        leftIcon={<Upload className="h-4 w-4" />}
        loading={busy}
        onClick={() => inputRef.current?.click()}
      >
        Restore a backup
      </Button>
    </>
  );
}
