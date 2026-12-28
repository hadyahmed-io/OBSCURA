import {
  EPISTEMIC_LABELS,
  type AuditEventRecord,
  type EpistemicLabel,
  type EvidenceDetail,
  type HypothesisRecord,
  type InconsistencyRecord,
  type InvestigationDetail,
  type InvestigationReportDocument,
  type RelationshipRecord,
  type ReportEntityEntry,
  type ReportEvidenceReference,
  type ReportHypothesisEntry,
  type ReportInconsistencyEntry,
  type ReportRelationshipEntry,
  type ReportTimelineEntry,
  type TimelineEventRecord,
  type EntitySummary,
} from '@obscura/shared';
import { analyzeGraph, InvestigationGraph } from '../graph-engine/index.js';
import {
  buildHypothesisComparisonMatrix,
  evaluateHypothesisStructure,
} from '../hypothesis-engine/index.js';
import { formatTemporalDisplay, reconstructTimeline } from '../timeline-engine/index.js';

export interface ReportEvidenceInput {
  readonly id: string;
  readonly title: string;
  readonly evidenceType: EvidenceDetail['evidenceType'];
  readonly source: string;
  readonly originalFilename: string | null;
  readonly fileSize: number | null;
  readonly mimeType: string | null;
  readonly sha256Hash: string | null;
  readonly processingStatus: EvidenceDetail['processingStatus'];
  readonly importedAt: string;
  readonly description: string;
  readonly extractedExcerpt: string;
}

export interface ReportAssemblyInput {
  readonly reportId: string;
  readonly generatedAt?: string;
  readonly generatedBy: {
    readonly id: string;
    readonly displayName: string;
    readonly email: string;
  };
  readonly investigation: InvestigationDetail;
  readonly evidence: readonly ReportEvidenceInput[];
  readonly entities: readonly (EntitySummary & { linkedEvidenceIds?: readonly string[] })[];
  readonly relationships: readonly RelationshipRecord[];
  readonly events: readonly TimelineEventRecord[];
  readonly inconsistencies: readonly InconsistencyRecord[];
  readonly hypotheses: readonly HypothesisRecord[];
  readonly auditEvents: readonly AuditEventRecord[];
  readonly totalAuditCount: number;
}

function formatRefCode(index: number): string {
  return `EV-${String(index + 1).padStart(3, '0')}`;
}

export function buildInvestigationReport(
  input: ReportAssemblyInput,
): InvestigationReportDocument {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const inv = input.investigation;

  // 1. Build deterministic [EV-###] citation registry
  const sortedEvidence = [...input.evidence].sort((a, b) =>
    a.importedAt.localeCompare(b.importedAt) || a.id.localeCompare(b.id),
  );
  const evidenceRefById = new Map<string, string>();
  const evidenceInventory: ReportEvidenceReference[] = sortedEvidence.map((ev, idx) => {
    const refCode = formatRefCode(idx);
    evidenceRefById.set(ev.id, refCode);
    return {
      refCode,
      id: ev.id,
      title: ev.title,
      evidenceType: ev.evidenceType,
      source: ev.source || 'Unspecified',
      originalFilename: ev.originalFilename,
      fileSize: ev.fileSize,
      mimeType: ev.mimeType,
      sha256Hash: ev.sha256Hash,
      processingStatus: ev.processingStatus,
      importedAt: ev.importedAt,
      description: ev.description,
      extractedExcerpt: ev.extractedExcerpt,
    };
  });

  const toEvidenceRefs = (ids: readonly string[]): string[] =>
    Array.from(
      new Set(
        ids
          .map((id) => evidenceRefById.get(id))
          .filter((code): code is string => Boolean(code)),
      ),
    ).sort();

  // 2. Graph Structural Analysis (Centrality, Components, Cycles)
  const graph = new InvestigationGraph();
  for (const ent of input.entities) {
    graph.addNode({
      id: ent.id,
      entityType: ent.entityType,
      name: ent.name,
      pinned: ent.pinned,
      graphX: ent.graphX,
      graphY: ent.graphY,
    });
  }
  for (const rel of input.relationships) {
    if (graph.hasNode(rel.sourceEntityId) && graph.hasNode(rel.targetEntityId)) {
      graph.addEdge({
        id: rel.id,
        sourceEntityId: rel.sourceEntityId,
        targetEntityId: rel.targetEntityId,
        relationshipType: rel.relationshipType,
        directionality: rel.directionality,
      });
    }
  }
  const graphMetrics = analyzeGraph(graph);
  const degreeById = new Map(graphMetrics.degreeCentrality.map((d) => [d.nodeId, d.totalDegree]));
  const betweennessById = new Map(
    graphMetrics.betweennessCentrality.entries.map((b) => [b.nodeId, b.normalized]),
  );

  const entityEntries: ReportEntityEntry[] = [...input.entities]
    .map((ent) => ({
      id: ent.id,
      name: ent.name,
      entityType: ent.entityType,
      aliases: [...ent.aliases],
      description: ent.description,
      attributes: { ...ent.attributes },
      confidence: ent.confidence,
      sourceReliability: ent.sourceReliability,
      degreeCentrality: degreeById.get(ent.id) ?? ent.degree,
      betweennessCentrality: Number((betweennessById.get(ent.id) ?? 0).toFixed(4)),
      supportingEvidenceRefs: toEvidenceRefs(ent.linkedEvidenceIds ?? []),
    }))
    .sort(
      (a, b) =>
        b.degreeCentrality - a.degreeCentrality ||
        b.betweennessCentrality - a.betweennessCentrality ||
        a.name.localeCompare(b.name),
    );

  const relationshipEntries: ReportRelationshipEntry[] = input.relationships.map((rel) => ({
    id: rel.id,
    sourceEntityName: rel.sourceEntityName,
    targetEntityName: rel.targetEntityName,
    relationshipType: rel.relationshipType,
    directionality: rel.directionality,
    assessmentStatus: rel.assessmentStatus,
    confidence: rel.confidence,
    description: rel.description,
    supportingEvidenceRefs: toEvidenceRefs(rel.supportingEvidenceIds),
  }));

  // 3. Timeline Reconstruction
  const entityNames: Record<string, string> = {};
  for (const ent of input.entities) entityNames[ent.id] = ent.name;
  const reconstructed = reconstructTimeline(input.events, { entityNames, displayTimeZone: 'UTC' });

  const titleOf = (id: string) => input.events.find((e) => e.id === id)?.title ?? 'an event';

  const timelineEntries: ReportTimelineEntry[] = [
    ...reconstructed.anchored,
    ...reconstructed.unanchored,
  ].map((item) => {
    const ev = item.event;
    const displayTimestamp =
      item.bounds.anchorStartMs !== null
        ? formatTemporalDisplay(item.bounds.anchorStartMs, ev.timezone, ev.timestampPrecision)
        : ev.rawDateText
          ? `No exact date ("${ev.rawDateText}")`
          : 'No date';
    return {
      id: ev.id,
      title: ev.title,
      category: ev.category,
      orderingStatus: item.orderingStatus,
      displayTimestamp,
      timezone: ev.timezone,
      timestampPrecision: ev.timestampPrecision,
      location: ev.location,
      description: ev.description,
      associatedEntityNames: ev.associatedEntities.map((e) => e.name),
      supportingEvidenceRefs: toEvidenceRefs(ev.supportingEvidenceIds),
      sourceReliability: ev.sourceReliability,
      confidence: ev.confidence,
    };
  });

  // 4. Detected Inconsistencies
  const inconsistencyEntries: ReportInconsistencyEntry[] = input.inconsistencies.map((inc) => ({
    id: inc.id,
    ruleId: inc.ruleId,
    ruleName: inc.ruleName,
    severity: inc.severity,
    status: inc.status,
    summary: inc.summary,
    explanation: inc.explanation,
    falsePositiveConsiderations: inc.falsePositiveConsiderations,
    differingFields: inc.differingFields.map((d) => ({ ...d })),
    supportingEvidenceRefs: toEvidenceRefs(inc.supportingEvidenceIds),
    reviewNotes: inc.reviewNotes,
    reviewedByName: inc.reviewedByName,
    reviewedAt: inc.reviewedAt,
  }));

  // 5. Hypotheses & ACH Structural Summary
  const activeHypCount = input.hypotheses.filter((h) => h.status !== 'archived').length;
  const hypothesisEntries: ReportHypothesisEntry[] = input.hypotheses.map((h) => {
    const diag = evaluateHypothesisStructure(h, Math.max(1, activeHypCount));
    const mapStance = (stance: 'supports' | 'contradicts' | 'contextual') =>
      h.evidenceLinks
        .filter((l) => l.stance === stance)
        .map((l) => ({
          refCode: evidenceRefById.get(l.evidenceId) ?? l.evidenceId.slice(0, 8),
          title: l.title,
          notes: l.notes,
        }));

    return {
      id: h.id,
      title: h.title,
      status: h.status,
      epistemicCategory: h.epistemicCategory,
      description: h.description,
      balanceLabel: diag.balanceLabel,
      assumptions: [...h.assumptions],
      unresolvedQuestions: [...h.unresolvedQuestions],
      investigatorAssessment: h.investigatorAssessment,
      supportingEvidence: mapStance('supports'),
      contradictingEvidence: mapStance('contradicts'),
      contextualEvidence: mapStance('contextual'),
      revisionCount: Math.max(1, h.revisionHistory.length),
    };
  });

  const matrix = buildHypothesisComparisonMatrix(
    input.hypotheses,
    sortedEvidence.map((e) => ({
      id: e.id,
      title: e.title,
      evidenceType: e.evidenceType,
      originalFilename: e.originalFilename,
    })),
  );

  // 6. Analyst Notes segregated by epistemic standing
  const notesByEpistemicLabel = Object.fromEntries(
    EPISTEMIC_LABELS.map((label) => [label, []]),
  ) as unknown as InvestigationReportDocument['analystInterpretations']['notesByEpistemicLabel'];

  for (const note of inv.notes) {
    notesByEpistemicLabel[note.epistemicLabel].push({
      id: note.id,
      title: note.title,
      content: note.content,
      authorName: note.authorName,
      updatedAt: note.updatedAt,
    });
  }

  // 7. Aggregated Unresolved Questions
  const unresolvedQuestions: InvestigationReportDocument['unresolvedQuestions'] = [];
  for (const h of input.hypotheses) {
    for (const q of h.unresolvedQuestions) {
      unresolvedQuestions.push({
        source: 'hypothesis',
        sourceTitle: h.title,
        question: q,
      });
    }
  }
  for (const inc of input.inconsistencies) {
    if (inc.status === 'unresolved') {
      unresolvedQuestions.push({
        source: 'inconsistency',
        sourceTitle: inc.ruleName,
        question: inc.summary,
      });
    }
  }
  for (const item of reconstructed.unanchored) {
    unresolvedQuestions.push({
      source: 'timeline',
      sourceTitle: item.event.title,
      question: `When did this happen?${
        item.event.rawDateText ? ` The source only says "${item.event.rawDateText}".` : ''
      }`,
    });
  }

  return {
    schemaVersion: '1.0.0',
    reportId: input.reportId,
    generatedAt,
    generatedBy: { ...input.generatedBy },
    epistemicClassificationNotice:
      'This report keeps three things apart: what the sources say, what Obscura found by comparing them, and what the people working on the case think. A conflict or a connection found automatically is a reason to look closer, not proof.',
    fictionalDemoNotice: inv.isDemo
      ? 'This is a made-up example. Every person, company, vessel, account, place and document in it is invented.'
      : null,
    summary: {
      investigationId: inv.id,
      title: inv.title,
      category: inv.category,
      status: inv.status,
      priority: inv.priority,
      progress: inv.progress,
      isDemo: inv.isDemo,
      ownerName: inv.ownerName,
      tags: inv.tags.map((t) => t.name),
      createdAt: inv.createdAt,
      updatedAt: inv.updatedAt,
      counts: {
        evidence: evidenceInventory.length,
        entities: entityEntries.length,
        relationships: relationshipEntries.length,
        events: timelineEntries.length,
        inconsistencies: inconsistencyEntries.length,
        unresolvedInconsistencies: inconsistencyEntries.filter((i) => i.status === 'unresolved')
          .length,
        hypotheses: hypothesisEntries.length,
        notes: inv.notes.length,
        auditEvents: input.totalAuditCount,
      },
    },
    scopeAndObjectives: {
      description: inv.description || 'No description yet.',
      objectives: inv.objectives || 'No goals written down yet.',
    },
    sourcedRecords: {
      evidenceInventory,
      entities: entityEntries,
      relationships: relationshipEntries,
      timeline: {
        anchoredCount: reconstructed.anchored.length,
        unanchoredCount: reconstructed.unanchored.length,
        establishedOrderCount: reconstructed.stats.establishedOrderCount,
        estimatedOrderCount: reconstructed.stats.estimatedOrderCount,
        anomalySummaries: reconstructed.anomalies.map((a) => a.summary),
        gapSummaries: reconstructed.gaps.map(
          (g) =>
            `Nothing is known between "${titleOf(g.beforeEventId)}" and "${titleOf(g.afterEventId)}"`,
        ),
        events: timelineEntries,
      },
    },
    analyticalFindings: {
      graphSummary: {
        nodeCount: graphMetrics.nodeCount,
        edgeCount: graphMetrics.edgeCount,
        connectedComponents: graphMetrics.componentCount,
        cycleCount: graphMetrics.cycles.length,
        topCentralEntities: entityEntries.slice(0, 5).map((e) => ({
          name: e.name,
          degree: e.degreeCentrality,
          betweenness: e.betweennessCentrality,
        })),
        epistemicNote:
          'Having many connections in this case does not mean having had a part in what happened.',
      },
      inconsistencies: inconsistencyEntries,
    },
    analystInterpretations: {
      hypotheses: hypothesisEntries,
      competingMatrixSummary: {
        comparedHypothesesCount: matrix.summary.comparedHypothesesCount,
        mappedEvidenceCount: matrix.summary.mappedEvidenceCount,
        diagnosticEvidenceCount: matrix.summary.diagnosticEvidenceCount,
        sharedConsistentCount: matrix.summary.sharedConsistentCount,
        epistemicNotice: matrix.summary.epistemicNotice,
      },
      notesByEpistemicLabel,
    },
    unresolvedQuestions,
    auditSummary: {
      totalEvents: input.totalAuditCount,
      recentActions: input.auditEvents.slice(0, 20).map((evt) => ({
        actionType: evt.actionType,
        targetType: evt.targetType,
        actorName: evt.actorName,
        createdAt: evt.createdAt,
      })),
    },
    methodologyAndLimitations: [
      'Files: the checksum (SHA-256) of a file shows whether it is still exactly what was added to the case. It does not show who made it, what happened to it before, or whether what it says is true.',
      'Times: each time keeps the time zone of its source. Where the time zone is not known, every zone in the world is considered possible, so the order of nearby events can be uncertain. It is marked where that is so.',
      'Connections: only connections someone recorded are shown. That none is recorded between two people does not mean there was none.',
      'Conflicts: found by fixed rules that compare the records. The same records always give the same result. A person decides whether each one is real.',
      'Theories: the evidence for and against each theory was judged by the people working on the case. Obscura does not work out how likely a theory is.',
    ],
  };
}
