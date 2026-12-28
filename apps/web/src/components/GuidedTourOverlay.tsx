import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button, ProgressBar } from '@obscura/ui';
import { GUIDED_TOUR_STEPS, useTourStore } from '../stores/tour-store.js';

export function GuidedTourOverlay() {
  const navigate = useNavigate();
  const { active, demoInvestigationId: caseId, stepIndex, goToStep, stopTour } = useTourStore();

  if (!active || !caseId) return null;

  const step = GUIDED_TOUR_STEPS[stepIndex]!;
  const total = GUIDED_TOUR_STEPS.length;
  const isLast = stepIndex === total - 1;

  const go = (index: number) => {
    goToStep(index);
    navigate(GUIDED_TOUR_STEPS[index]!.buildRoute(caseId));
  };

  return (
    <aside
      aria-label="Tour of the example case"
      className="print-blue no-print fixed right-3 bottom-3 left-3 z-40 rounded-xl bg-ground p-4 text-ink shadow-pop sm:left-auto sm:w-96"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0" aria-live="polite">
          <h2 className="text-base font-bold">{step.title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-soft">{step.instructions}</p>
        </div>
        <button
          type="button"
          onClick={stopTour}
          aria-label="End the tour"
          className="-mt-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-soft hover:bg-raised hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ProgressBar
        className="mt-3"
        label={`Step ${stepIndex + 1} of ${total}`}
        value={((stepIndex + 1) / total) * 100}
        showLabel={false}
      />
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-2xs tabular-nums text-soft">
          Step {stepIndex + 1} of {total}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
            disabled={stepIndex === 0}
            onClick={() => go(stepIndex - 1)}
          >
            Back
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => navigate(step.buildRoute(caseId))}
          >
            Show page
          </Button>
          {isLast ? (
            <Button variant="primary" size="xs" onClick={stopTour}>
              Finish
            </Button>
          ) : (
            <Button variant="primary" size="xs" onClick={() => go(stepIndex + 1)}>
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
