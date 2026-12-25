import type { BuiltInRuleDescriptor, InconsistencySeverity } from '@obscura/shared';
import { BUILT_IN_CONTRADICTION_RULES } from './built-in-rules.js';
import { evaluateCustomRule } from './custom-rules.js';
import type {
  ContradictionAnalysisInput,
  ContradictionEngineResult,
  DetectedInconsistencyCandidate,
} from './types.js';

const SEVERITY_RANK: Record<InconsistencySeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function getBuiltInRuleDescriptors(): BuiltInRuleDescriptor[] {
  return BUILT_IN_CONTRADICTION_RULES.map((rule) => ({
    id: rule.id,
    name: rule.name,
    category: rule.category,
    description: rule.description,
    inputRequirements: [...rule.inputRequirements],
    defaultSeverity: rule.defaultSeverity,
    falsePositiveConsiderations: rule.falsePositiveConsiderations,
  }));
}

/**
 * Executes all enabled built-in deterministic contradiction detection rules plus
 * investigator-defined custom rules against a normalized investigation snapshot.
 *
 * Guarantees:
 * - Fully deterministic (same input -> identical fingerprints & ordering).
 * - Explainable (every finding cites ruleId, involved records, differing fields, evidence, and FP guidance).
 * - Never declares truth or converts a discrepancy into an automated accusation.
 */
export function runContradictionAnalysis(
  input: ContradictionAnalysisInput,
): ContradictionEngineResult {
  const byFingerprint = new Map<string, DetectedInconsistencyCandidate>();
  let rulesEvaluated = 0;
  let customRulesEvaluated = 0;

  for (const rule of BUILT_IN_CONTRADICTION_RULES) {
    if (input.disabledRuleIds?.has(rule.id)) continue;
    rulesEvaluated += 1;
    const detected = rule.evaluate(input);
    for (const candidate of detected) {
      if (!byFingerprint.has(candidate.fingerprint)) {
        byFingerprint.set(candidate.fingerprint, candidate);
      }
    }
  }

  for (const customRule of input.customRules ?? []) {
    if (!customRule.enabled) continue;
    customRulesEvaluated += 1;
    const detected = evaluateCustomRule(customRule, input);
    for (const candidate of detected) {
      if (!byFingerprint.has(candidate.fingerprint)) {
        byFingerprint.set(candidate.fingerprint, candidate);
      }
    }
  }

  const findings = Array.from(byFingerprint.values()).sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const ruleDiff = a.ruleId.localeCompare(b.ruleId);
    if (ruleDiff !== 0) return ruleDiff;
    return a.fingerprint.localeCompare(b.fingerprint);
  });

  return {
    findings,
    rulesEvaluated,
    customRulesEvaluated,
    builtInRules: getBuiltInRuleDescriptors(),
  };
}
