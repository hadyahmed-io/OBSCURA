import { useEffect, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FolderPlus, Compass } from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { Button, EmptyState, NoticeBanner, PageHeader, Panel } from '@obscura/ui';
import { useExampleCase } from '../lib/example-case.js';
import { RestoreBackupButton } from './RestoreBackupButton.js';
import { useCaseStore } from '../stores/case-store.js';
import { useUiStore } from '../stores/ui-store.js';

export function LoadingLine({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex items-center gap-2.5 py-10 text-xs text-soft">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent"
      />
      {children}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <NoticeBanner
      tone="danger"
      role="alert"
      title="This could not be loaded"
      actions={
        <Button size="xs" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      {message}
    </NoticeBanner>
  );
}

export function NoCases() {
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const example = useExampleCase();
  return (
    <Panel>
      <EmptyState
        icon={<FolderPlus className="h-5 w-5" />}
        title="There are no cases yet"
        description="Everything in Obscura belongs to a case. Create one, or look around the made-up example first."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              Create a case
            </Button>
            <Button
              size="sm"
              leftIcon={<Compass className="h-4 w-4" />}
              loading={example.busy}
              onClick={() => void example.open()}
            >
              Open the example case
            </Button>
            <RestoreBackupButton />
          </div>
        }
      />
    </Panel>
  );
}

/**
 * The frame around a section that belongs to one case. The case comes from the address, then
 * from the one last open, then the most recent. The address is updated so it can be shared.
 */
export function CaseSection({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: (current: InvestigationSummary) => ReactNode;
  children: (caseId: string, current: InvestigationSummary | null) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const { cases, status, error, refresh } = useCaseStore();
  const lastOpen = useUiStore((s) => s.activeInvestigationContext);
  const setActive = useUiStore((s) => s.setActiveInvestigationContext);

  const fromAddress = params.get('investigationId');
  const fallback =
    cases.find((c) => c.id === lastOpen?.id) ?? cases.find((c) => c.status !== 'archived');
  const caseId = fromAddress ?? fallback?.id ?? null;
  const current = cases.find((c) => c.id === caseId) ?? null;

  useEffect(() => {
    if (fromAddress || !caseId) return;
    setParams(
      (prev) => {
        prev.set('investigationId', caseId);
        return prev;
      },
      { replace: true },
    );
  }, [caseId, fromAddress, setParams]);

  useEffect(() => {
    if (current) setActive({ id: current.id, title: current.title });
  }, [current?.id, current?.title, setActive]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      <PageHeader
        title={title}
        description={description}
        actions={current ? actions?.(current) : undefined}
      />
      {caseId ? (
        children(caseId, current)
      ) : status === 'error' ? (
        <LoadError message={error ?? ''} onRetry={() => void refresh()} />
      ) : status === 'ready' ? (
        <NoCases />
      ) : (
        <LoadingLine>Loading your cases</LoadingLine>
      )}
    </div>
  );
}
