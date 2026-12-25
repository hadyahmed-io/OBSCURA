import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  X,
} from 'lucide-react';
import { Badge, Button, ProgressBar } from '@obscura/ui';
import { GUIDED_TOUR_STEPS, useTourStore } from '../stores/tour-store.js';

export function GuidedTourOverlay() {
  const navigate = useNavigate();
  const active = useTourStore((s) => s.active);
  const demoId = useTourStore((s) => s.demoInvestigationId);
  const stepIndex = useTourStore((s) => s.stepIndex);
  const completedSteps = useTourStore((s) => s.completedSteps);
  const goToStep = useTourStore((s) => s.goToStep);
  const stopTour = useTourStore((s) => s.stopTour);

  if (!active || !demoId) return null;

  const step = GUIDED_TOUR_STEPS[stepIndex]!;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === GUIDED_TOUR_STEPS.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / GUIDED_TOUR_STEPS.length) * 100);

  const navigateToStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, nextIdx));
    goToStep(clamped);
    navigate(GUIDED_TOUR_STEPS[clamped]!.buildRoute(demoId));
  };

  return (
    <aside
      aria-label="OBSCURA Guided Investigation Tour"
      className="fixed bottom-10 right-4 z-40 w-[396px] max-w-[calc(100vw-2rem)] rounded-[10px] border border-[#9874D9]/55 bg-[#100E18] shadow-[0_24px_64px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.05)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#2A2340] bg-[#171225] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="h-4 w-4 text-[#9874D9] shrink-0" />
          <span className="text-xs font-semibold text-[#E8EAF0] truncate">
            Guided Demo · Step {stepIndex + 1} / {GUIDED_TOUR_STEPS.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge tone="violet" dot>
            Demo Environment
          </Badge>
          <button
            type="button"
            onClick={stopTour}
            aria-label="Close guided tour"
            className="rounded-[5px] p-1 text-[#9299A8] hover:bg-[#231C38] hover:text-[#E8EAF0] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3">
        <ProgressBar value={progressPct} />

        <div>
          <h3 className="text-[13.5px] font-semibold text-[#F1F3F6]">{step.title}</h3>
          <p className="mt-0.5 text-xs font-medium text-[#8EB4F7]">{step.objective}</p>
          <p className="mt-2 text-xs leading-relaxed text-[#B6C2D4]">{step.instructions}</p>
        </div>

        {/* Mini step indicator dots */}
        <div className="flex items-center gap-1 pt-1">
          {GUIDED_TOUR_STEPS.map((s) => {
            const current = s.index === stepIndex;
            const visited = completedSteps.includes(s.index);
            return (
              <button
                key={s.index}
                type="button"
                title={s.title}
                aria-label={`Jump to ${s.title}`}
                onClick={() => navigateToStep(s.index)}
                className={`h-1.5 flex-1 rounded-full transition-colors cursor-pointer ${
                  current
                    ? 'bg-[#9874D9]'
                    : visited
                      ? 'bg-[#35B99A]/75 hover:bg-[#35B99A]'
                      : 'bg-[#252236] hover:bg-[#3B3457]'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#1A2334] pt-2.5">
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
            disabled={isFirst}
            onClick={() => navigateToStep(stepIndex - 1)}
          >
            Back
          </Button>

          <Button
            variant="secondary"
            size="xs"
            leftIcon={<ExternalLink className="h-3 w-3" />}
            onClick={() => navigate(step.buildRoute(demoId))}
          >
            Open View
          </Button>

          {isLast ? (
            <Button
              variant="primary"
              size="xs"
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={stopTour}
            >
              Finish Tour
            </Button>
          ) : (
            <Button
              variant="primary"
              size="xs"
              onClick={() => navigateToStep(stepIndex + 1)}
            >
              <span>Next Step</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
