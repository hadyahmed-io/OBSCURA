export {
  BUILT_IN_CONTRADICTION_RULES,
  buildInconsistencyFingerprint,
} from './built-in-rules.js';
export { evaluateCustomRule } from './custom-rules.js';
export {
  getBuiltInRuleDescriptors,
  runContradictionAnalysis,
} from './engine.js';
export type {
  ContradictionAnalysisInput,
  ContradictionEngineResult,
  ContradictionEntityInput,
  ContradictionEventInput,
  ContradictionEvidenceInput,
  ContradictionNoteInput,
  ContradictionRelationshipInput,
  ContradictionRuleDefinition,
  CustomRuleDefinitionInput,
  DetectedInconsistencyCandidate,
} from './types.js';
