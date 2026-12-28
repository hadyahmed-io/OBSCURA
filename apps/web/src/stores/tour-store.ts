import { create } from 'zustand';

export interface GuidedTourStep {
  readonly index: number;
  readonly title: string;
  readonly instructions: string;
  readonly buildRoute: (demoInvestigationId: string) => string;
}

export const GUIDED_TOUR_STEPS: readonly GuidedTourStep[] = [
  {
    index: 0,
    title: 'Start with the case',
    instructions:
      'Four containers went missing from the ship MV Albatross. Everything in this case is made up. The overview says what the investigation is trying to find out and what has been collected so far.',
    buildRoute: (id) => `/investigations/${id}`,
  },
  {
    index: 1,
    title: 'Open a piece of evidence',
    instructions:
      'Choose any item, for example "Cold-Chain IoT Temperature Sensor Log". You can read its contents, see where it came from, and check that the file has not changed since it was added.',
    buildRoute: (id) => `/evidence?investigationId=${id}`,
  },
  {
    index: 2,
    title: 'Look up a person',
    instructions:
      'Choose "Henrik Lindholm". You will see other names they go by, their details, and the evidence that mentions them. There is also a "Henrik Lindholme": one person or two?',
    buildRoute: (id) => `/entities?investigationId=${id}`,
  },
  {
    index: 3,
    title: 'Follow the connections',
    instructions:
      'Each line is a link between two records. Select one to see the evidence behind it. Use "Find path" to see how two people or places are connected.',
    buildRoute: (id) => `/graph?investigationId=${id}`,
  },
  {
    index: 4,
    title: 'Put events in order',
    instructions:
      'Events recorded in Lisbon, Zurich and UTC are placed on one timeline. Look for Henrik Lindholm in two places at once, and for events whose exact time is not known.',
    buildRoute: (id) => `/timeline?investigationId=${id}`,
  },
  {
    index: 5,
    title: 'Check what does not match',
    instructions:
      'Obscura compares records and lists the ones that disagree, such as two arrival dates for one ship. You decide whether each one matters.',
    buildRoute: (id) => `/analysis?investigationId=${id}`,
  },
  {
    index: 6,
    title: 'Compare the explanations',
    instructions:
      'Three explanations are being considered. Open "Compare" to see which evidence fits each one, and which evidence tells them apart.',
    buildRoute: (id) => `/hypotheses?investigationId=${id}`,
  },
  {
    index: 7,
    title: 'Share the result',
    instructions:
      'The report brings the case together, with a reference to the evidence behind each statement. Choose the sections you want, then print it or download it.',
    buildRoute: (id) => `/reports?investigationId=${id}`,
  },
];

interface TourState {
  active: boolean;
  demoInvestigationId: string | null;
  stepIndex: number;
  startTour: (demoInvestigationId: string) => void;
  goToStep: (index: number) => void;
  stopTour: () => void;
  reset: () => void;
}

const idle = { active: false, demoInvestigationId: null, stepIndex: 0 };

export const useTourStore = create<TourState>((set) => ({
  ...idle,
  startTour: (demoInvestigationId) => set({ active: true, demoInvestigationId, stepIndex: 0 }),
  goToStep: (index) =>
    set({ stepIndex: Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, index)) }),
  stopTour: () => set({ active: false }),
  reset: () => set(idle),
}));
