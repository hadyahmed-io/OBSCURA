import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Layers } from 'lucide-react';
import { Badge, Button, Panel } from '@obscura/ui';
import { useUiStore } from '../stores/ui-store.js';

interface PhaseModulePageProps {
  title: string;
  phase: number;
  summary: string;
  deliverables: string[];
  databaseTables: string[];
}

export function PhaseModulePage({
  title,
  phase,
  summary,
  deliverables,
  databaseTables,
}: PhaseModulePageProps) {
  const navigate = useNavigate();
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  useEffect(() => {
    setActiveContext(null);
  }, [setActiveContext]);

  return (
    <div className="max-w-3xl mx-auto space-y-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Badge tone="violet" mono>
              PHASE {phase} MODULE
            </Badge>
            <Badge tone="neutral" mono>
              SCHEMA PROVISIONED
            </Badge>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EAF0]">{title}</h1>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<ArrowRight className="h-3.5 w-3.5" />}
          onClick={() => navigate('/investigations')}
        >
          Open Investigations
        </Button>
      </div>

      <Panel>
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[5px] border border-[#242E40] bg-[#121722] text-[#8B7CF6]">
            <Layers className="h-4 w-4" />
          </div>
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-[#C2CCDC]">{summary}</p>
            <p className="text-[11px] leading-relaxed text-[#7D8A9F]">
              Per OBSCURA engineering policy, this subsystem is not simulated with mock data or
              non-functional controls during Phase 1. Its PostgreSQL tables and domain types are
              already in place so Phase {phase} can build directly on this foundation.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-[#1A202C] pt-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-2">
              Planned Phase {phase} Engineering Scope
            </p>
            <ul className="space-y-1.5 text-xs text-[#9BA7BA]">
              {deliverables.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="text-[#5B8DEF] mt-0.5">▪</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-2">
              Provisioned PostgreSQL Tables
            </p>
            <div className="flex flex-wrap gap-1.5">
              {databaseTables.map((table) => (
                <Badge key={table} tone="neutral" mono>
                  {table}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}
