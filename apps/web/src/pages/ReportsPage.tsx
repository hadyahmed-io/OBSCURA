import { useCallback, useEffect, useState } from 'react';
import { Archive, Braces, Download, Printer } from 'lucide-react';
import type { InvestigationReportDocument, ReportSectionSelection } from '@obscura/shared';
import { Button, Checkbox } from '@obscura/ui';
import { api } from '../api/client.js';
import { CaseSection, LoadError, LoadingLine } from '../components/CaseSection.js';
import { ReportDocument } from '../components/report/ReportDocument.js';
import { RestoreBackupButton } from '../components/RestoreBackupButton.js';
import { errorText, notifyDone, notifyFailed } from '../lib/notify.js';

const SECTIONS: ReadonlyArray<[keyof ReportSectionSelection, string]> = [
  ['includeEvidenceInventory', 'Evidence'],
  ['includeEntities', 'People and things'],
  ['includeRelationships', 'Connections'],
  ['includeTimeline', 'Timeline'],
  ['includeInconsistencies', 'Conflicts'],
  ['includeHypotheses', 'Theories'],
  ['includeAnalystNotes', 'Notes'],
  ['includeAuditSummary', 'Activity'],
];

function CaseReport({ caseId }: { caseId: string }) {
  const [report, setReport] = useState<InvestigationReportDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pdf' | 'json' | 'backup' | null>(null);
  const [sections, setSections] = useState<ReportSectionSelection>({
    includeEvidenceInventory: true,
    includeEntities: true,
    includeRelationships: true,
    includeTimeline: true,
    includeInconsistencies: true,
    includeHypotheses: true,
    includeAnalystNotes: true,
    includeAuditSummary: true,
  });

  const load = useCallback(async () => {
    try {
      setReport(await api.reports.preview(caseId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [caseId]);

  useEffect(() => {
    void load();
    window.addEventListener('obscura:data-mutated', load);
    return () => window.removeEventListener('obscura:data-mutated', load);
  }, [load]);

  const download = async (
    kind: 'pdf' | 'json' | 'backup',
    get: () => Promise<{ filename: string }>,
  ) => {
    setBusy(kind);
    try {
      const { filename } = await get();
      notifyDone(kind === 'backup' ? 'Backup downloaded' : 'Report downloaded', filename);
    } catch (err) {
      notifyFailed('The download failed', err);
    } finally {
      setBusy(null);
    }
  };

  const print = () => {
    // Browsers offer the page title as the file name when printing to PDF.
    const before = document.title;
    if (report) document.title = report.summary.title;
    window.addEventListener('afterprint', () => (document.title = before), { once: true });
    window.print();
  };

  if (!report) {
    return error ? (
      <LoadError message={error} onRetry={() => void load()} />
    ) : (
      <LoadingLine>Putting the report together</LoadingLine>
    );
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] print:block">
      <aside className="no-print space-y-7 lg:sticky lg:top-0 lg:order-2">
        <section>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <Button
              variant="primary"
              leftIcon={<Download className="h-4 w-4" />}
              loading={busy === 'pdf'}
              onClick={() => void download('pdf', () => api.reports.downloadPdf(caseId, sections))}
            >
              Download PDF
            </Button>
            <Button leftIcon={<Printer className="h-4 w-4" />} onClick={print}>
              Print
            </Button>
          </div>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold">Include</legend>
            <div className="mt-1 grid grid-cols-2 lg:grid-cols-1">
              {SECTIONS.map(([key, label]) => (
                <Checkbox
                  key={key}
                  className="py-1.5"
                  checked={sections[key]}
                  onChange={(on) => setSections((prev) => ({ ...prev, [key]: on }))}
                  label={label}
                />
              ))}
            </div>
          </fieldset>
        </section>
        <section>
          <h2 className="text-sm font-semibold">For other programs</h2>
          <p className="mt-1 mb-2 text-xs text-soft">The whole report as data (JSON).</p>
          <Button
            size="sm"
            leftIcon={<Braces className="h-4 w-4" />}
            loading={busy === 'json'}
            onClick={() => void download('json', () => api.reports.downloadJson(caseId))}
          >
            Download data
          </Button>
        </section>
        <section>
          <h2 className="text-sm font-semibold">Backup</h2>
          <p className="mt-1 mb-2 text-xs text-soft">
            Everything written in this case, to restore here or on another computer. The original
            files are not in it, so keep those too.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              leftIcon={<Archive className="h-4 w-4" />}
              loading={busy === 'backup'}
              onClick={() => void download('backup', () => api.reports.downloadBackup(caseId))}
            >
              Download backup
            </Button>
            <RestoreBackupButton />
          </div>
        </section>
      </aside>
      <div className="min-w-0 lg:order-1">
        {error && (
          <div className="no-print mb-4">
            <LoadError message={error} onRetry={() => void load()} />
          </div>
        )}
        <ReportDocument report={report} sections={sections} />
      </div>
    </div>
  );
}

export function ReportsPage() {
  return (
    <CaseSection
      title="Report"
      description="The whole case in one document, to print, send or keep."
    >
      {(caseId) => <CaseReport key={caseId} caseId={caseId} />}
    </CaseSection>
  );
}
