import { create } from 'zustand';

export interface GuidedTourStep {
  readonly index: number;
  readonly title: string;
  readonly objective: string;
  readonly instructions: string;
  readonly buildRoute: (demoInvestigationId: string) => string;
}

export const GUIDED_TOUR_STEPS: readonly GuidedTourStep[] = [
  {
    index: 0,
    title: '1. Open the Demonstration Case',
    objective: 'Review case scope, objectives, and epistemic analyst notes.',
    instructions:
      'Explore the Overview tab for "Operation Glass Harbor (Fictional Demo)". Notice the FICTIONAL DEMO badge and real live metrics (22 evidence records, 14 entities, 16 timeline events, 3 competing hypotheses).',
    buildRoute: (id) => `/investigations/${id}`,
  },
  {
    index: 1,
    title: '2. Inspect a Piece of Evidence',
    objective: 'Examine immutable evidence hashes, provenance, and extracted content.',
    instructions:
      'Click any evidence item (such as "Corvina Berth 7 Manifest Export" or "Cold-Chain IoT Temperature Sensor Log") to open the Evidence Inspector, check its SHA-256 digest, duplicate hash matches, and linked entities.',
    buildRoute: (id) => `/evidence?investigationId=${id}`,
  },
  {
    index: 2,
    title: '3. Explore an Entity',
    objective: 'Inspect structured entity attributes, aliases, and confidence assessments.',
    instructions:
      'Select "Henrik Lindholm" or "MV Albatross" to inspect aliases, structured passport/IMO attributes, linked evidence citations, and notice the alternate spelling record "Henrik Lindholme".',
    buildRoute: (id) => `/entities?investigationId=${id}`,
  },
  {
    index: 3,
    title: '4. Discover a Relationship',
    objective: 'Traverse the network graph, inspect citations, and compute centrality.',
    instructions:
      'Click nodes or edges in the Relationship Graph (for example the opposing SUPPORTS / CONTRADICTS links between Henrik Lindholm and Berth 7), try Path Finder, or open Analytics to inspect Brandes betweenness centrality.',
    buildRoute: (id) => `/graph?investigationId=${id}`,
  },
  {
    index: 4,
    title: '5. Reconstruct a Timeline',
    objective: 'Compare multi-timezone sequences, uncertainty windows, and anomalies.',
    instructions:
      'Examine the Proportional Swimlane Track across Europe/Lisbon, Europe/Zurich, and UTC. Click the Temporal Analysis Findings callout to highlight Henrik Lindholm’s overlapping Geneva and Corvina sightings.',
    buildRoute: (id) => `/timeline?investigationId=${id}`,
  },
  {
    index: 5,
    title: '6. Review a Detected Inconsistency',
    objective: 'Inspect deterministic contradiction findings and false-positive guidance.',
    instructions:
      'Click through the Discrepancy Review Queue (duplicate hashes, conflicting passports, conflicting arrival dates, and custom seal status rule). Review side-by-side Differing Fields and triage a finding.',
    buildRoute: (id) => `/analysis?investigationId=${id}`,
  },
  {
    index: 6,
    title: '7. Compare Competing Hypotheses',
    objective: 'Evaluate diagnostic evidence in the ACH Competing Matrix.',
    instructions:
      'Switch to the "Competing Matrix (ACH)" sub-tab to see how Cold-Chain IoT Logs and Sable Freeport’s negative receipt act as DIAGNOSTIC evidence differentiating H1 from H2 and H3 — with zero fabricated probabilities.',
    buildRoute: (id) => `/hypotheses?investigationId=${id}`,
  },
  {
    index: 7,
    title: '8. Generate an Investigation Report',
    objective: 'Export a traceable PDF 1.4 dossier or structured JSON archive.',
    instructions:
      'Inspect the structured dossier preview with traceable [EV-###] citations and strict epistemic separation, then click "Export PDF Dossier" or "Export JSON Report". You can reset demo data anytime.',
    buildRoute: (id) => `/reports?investigationId=${id}`,
  },
];

interface TourState {
  active: boolean;
  demoInvestigationId: string | null;
  stepIndex: number;
  completedSteps: number[];
  startTour: (demoInvestigationId: string) => void;
  goToStep: (index: number) => void;
  markCompleted: (index: number) => void;
  stopTour: () => void;
}

export const useTourStore = create<TourState>((set) => ({
  active: false,
  demoInvestigationId: null,
  stepIndex: 0,
  completedSteps: [],

  startTour: (demoInvestigationId) =>
    set({
      active: true,
      demoInvestigationId,
      stepIndex: 0,
      completedSteps: [0],
    }),

  goToStep: (index) =>
    set((state) => {
      const clamped = Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, index));
      const completed = state.completedSteps.includes(clamped)
        ? state.completedSteps
        : [...state.completedSteps, clamped];
      return { stepIndex: clamped, completedSteps: completed };
    }),

  markCompleted: (index) =>
    set((state) => ({
      completedSteps: state.completedSteps.includes(index)
        ? state.completedSteps
        : [...state.completedSteps, index],
    })),

  stopTour: () => set({ active: false }),
}));
