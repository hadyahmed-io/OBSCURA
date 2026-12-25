import { performance } from 'node:perf_hooks';
import {
  bfs,
  buildInvestigationReport,
  computeBetweennessCentrality,
  computeDegreeCentrality,
  computeForceLayout,
  detectCycles,
  extractSubgraph,
  findConnectedComponents,
  findShortestPath,
  IncrementalSha256,
  InvertedSearchIndex,
  reconstructTimeline,
  renderReportToPdf,
  runContradictionAnalysis,
  InvestigationGraph,
  type ContradictionAnalysisInput,
  type GraphEdge,
  type GraphNode,
  type TimelineEventInput,
} from '../index.js';

interface BenchmarkEntry {
  engine: string;
  operation: string;
  dataset: string;
  durationMs: number;
  throughput: string;
  heapDeltaMb: number;
  notes: string;
}

// Deterministic xorshift32 PRNG so benchmark graphs/datasets are reproducible across runs.
function createPrng(seed = 0x5f3759df) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function measure<T>(fn: () => T): { result: T; durationMs: number; heapDeltaMb: number } {
  const heapBefore = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  const result = fn();
  const durationMs = performance.now() - t0;
  const heapAfter = process.memoryUsage().heapUsed;
  return {
    result,
    durationMs,
    heapDeltaMb: Number(((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2)),
  };
}

function medianMs(iterations: number, fn: () => void): number {
  const samples: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return Number(samples[Math.floor(samples.length / 2)]!.toFixed(2));
}

function buildSyntheticGraph(nodeCount: number, edgeCount: number, seed: number): InvestigationGraph {
  const rand = createPrng(seed);
  const entityTypes = [
    'person',
    'organization',
    'location',
    'account',
    'vehicle',
    'device',
    'document',
  ] as const;
  const relTypes = [
    'KNOWN_ASSOCIATE',
    'WORKED_FOR',
    'LOCATED_AT',
    'OWNED_BY',
    'SENT_TO',
    'MENTIONED_IN',
    'CONNECTED_TO',
  ] as const;

  const nodes: GraphNode[] = [];
  for (let i = 0; i < nodeCount; i += 1) {
    nodes.push({
      id: `n-${i}`,
      entityType: entityTypes[i % entityTypes.length]!,
      name: `Subject ${i} Corridor`,
      aliases: i % 5 === 0 ? [`Alias-${i}`] : [],
      confidence: 'medium',
    });
  }

  const edges: GraphEdge[] = [];
  for (let i = 0; i < edgeCount; i += 1) {
    const srcIdx = i < nodeCount - 1 ? i : Math.floor(rand() * nodeCount);
    const dstIdx =
      i < nodeCount - 1
        ? i + 1
        : (srcIdx + 1 + Math.floor(rand() * (nodeCount - 1))) % nodeCount;
    edges.push({
      id: `e-${i}`,
      sourceEntityId: `n-${srcIdx}`,
      targetEntityId: `n-${dstIdx}`,
      relationshipType: relTypes[i % relTypes.length]!,
      directionality: i % 3 === 0 ? 'bidirectional' : 'directed',
      assessmentStatus: 'corroborated',
      confidence: 'medium',
      supportingEvidenceIds: ['evid-0'],
    });
  }

  return new InvestigationGraph(nodes, edges);
}

function runAllBenchmarks(): BenchmarkEntry[] {
  const results: BenchmarkEntry[] = [];
  const rand = createPrng(20261225);

  // ---------------------------------------------------------------------------
  // 1. GRAPH ENGINE BENCHMARKS
  // ---------------------------------------------------------------------------
  const graphBuild = measure(() => buildSyntheticGraph(1000, 3500, 101));
  const largeGraph = graphBuild.result;
  results.push({
    engine: 'graph-engine',
    operation: 'Index graph (adjacency maps)',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: Number(graphBuild.durationMs.toFixed(2)),
    throughput: `${Math.round(3500 / Math.max(0.001, graphBuild.durationMs / 1000))} edges/s`,
    heapDeltaMb: graphBuild.heapDeltaMb,
    notes: 'O(V + E) dual directed/undirected Map index',
  });

  const bfsMs = medianMs(15, () => {
    bfs(largeGraph, 'n-0', { directed: false });
  });
  results.push({
    engine: 'graph-engine',
    operation: 'BFS full traversal (median of 15)',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: bfsMs,
    throughput: `${Math.round(1000 / Math.max(0.0001, bfsMs / 1000))} nodes/s`,
    heapDeltaMb: 0,
    notes: 'O(1) head-pointer queue, zero Array.shift()',
  });

  const spMs = medianMs(15, () => {
    findShortestPath(largeGraph, 'n-0', 'n-942', { directed: false });
  });
  results.push({
    engine: 'graph-engine',
    operation: 'Shortest path discovery (median of 15)',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: spMs,
    throughput: `${Math.round(1000 / Math.max(0.001, spMs))} queries/s`,
    heapDeltaMb: 0,
    notes: 'Unweighted shortest path + predecessor reconstruction',
  });

  const cc = measure(() => findConnectedComponents(largeGraph));
  results.push({
    engine: 'graph-engine',
    operation: 'Connected components',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: Number(cc.durationMs.toFixed(2)),
    throughput: `${cc.result.length} component(s)`,
    heapDeltaMb: cc.heapDeltaMb,
    notes: 'O(V + E) iterative scan',
  });

  const deg = measure(() => computeDegreeCentrality(largeGraph));
  results.push({
    engine: 'graph-engine',
    operation: 'Degree centrality',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: Number(deg.durationMs.toFixed(2)),
    throughput: `${deg.result.length} ranked nodes`,
    heapDeltaMb: deg.heapDeltaMb,
    notes: 'O(V log V) sort over O(1) adjacency degree counts',
  });

  const mediumGraph = buildSyntheticGraph(300, 950, 202);
  const btw = measure(() =>
    computeBetweennessCentrality(mediumGraph, { directed: false, maxNodes: 350 }),
  );
  results.push({
    engine: 'graph-engine',
    operation: 'Brandes betweenness centrality (exact)',
    dataset: '300 nodes / 950 edges',
    durationMs: Number(btw.durationMs.toFixed(2)),
    throughput: `${Math.round(300 / Math.max(0.001, btw.durationMs / 1000))} sources/s`,
    heapDeltaMb: btw.heapDeltaMb,
    notes: `O(V * E) Brandes exact (computed=${btw.result.computed})`,
  });

  const cyc = measure(() => detectCycles(largeGraph, { directed: true, maxCycles: 40 }));
  results.push({
    engine: 'graph-engine',
    operation: 'Directed cycle detection (cap 40)',
    dataset: '1,000 nodes / 3,500 edges',
    durationMs: Number(cyc.durationMs.toFixed(2)),
    throughput: `${cyc.result.length} cycles found`,
    heapDeltaMb: cyc.heapDeltaMb,
    notes: '3-color DFS with early termination cap',
  });

  const sub = measure(() =>
    extractSubgraph(largeGraph, { nodeTypes: new Set(['person', 'organization', 'account']) }),
  );
  results.push({
    engine: 'graph-engine',
    operation: 'Induced subgraph extraction',
    dataset: '1,000 -> ~430 filtered nodes',
    durationMs: Number(sub.durationMs.toFixed(2)),
    throughput: `${sub.result.nodeCount} nodes / ${sub.result.edgeCount} edges`,
    heapDeltaMb: sub.heapDeltaMb,
    notes: 'Immutable filtered graph copy',
  });

  const layout = measure(() =>
    computeForceLayout(mediumGraph, { width: 1200, height: 800, iterations: 60 }),
  );
  results.push({
    engine: 'graph-engine',
    operation: 'Force-directed layout (60 iters)',
    dataset: '300 nodes / 950 edges',
    durationMs: Number(layout.durationMs.toFixed(2)),
    throughput: `${Object.keys(layout.result).length} positioned nodes`,
    heapDeltaMb: layout.heapDeltaMb,
    notes: 'Deterministic Fruchterman-Reingold (runs in Web Worker in browser)',
  });

  // ---------------------------------------------------------------------------
  // 2. SEARCH ENGINE BENCHMARKS
  // ---------------------------------------------------------------------------
  const vocab = [
    'albatross',
    'berth',
    'customs',
    'manifest',
    'container',
    'telemetry',
    'transponder',
    'corvina',
    'lindholm',
    'orchid',
    'transfer',
    'seal',
    'refrigerated',
    'clearance',
    'invoice',
    'terminal',
    'geneva',
    'freeport',
    'shipping',
    'anomaly',
    'harbor',
    'brokerage',
    'audit',
    'inspection',
  ];

  const searchIndex = new InvertedSearchIndex<{ recordType: string; investigationId: string }>();
  const docs = Array.from({ length: 2000 }, (_, i) => {
    const pick = (offset: number) =>
      vocab[(i * 7 + offset * 3 + Math.floor(rand() * 5)) % vocab.length]!;
    return {
      id: `doc-${i}`,
      fields: {
        title: `${pick(0)} ${pick(1)} record ${i}`,
        description: `${pick(2)} ${pick(3)}`,
        extractedText:
          i % 25 === 0
            ? `Port of Corvina berth terminal customs manifest verified container KCL-${4400 + i} during blackout window.`
            : `Observed ${pick(4)} ${pick(5)} ${pick(6)} ${pick(7)} ${pick(8)} ${pick(9)} linked with ${pick(10)} ${pick(11)} review ${i}.`,
        tags: `${pick(12)} ${pick(13)}`,
      },
      metadata: {
        recordType: i % 3 === 0 ? 'evidence' : i % 3 === 1 ? 'entity' : 'event',
        investigationId: `inv-${i % 10}`,
      },
    };
  });

  const idxBuild = measure(() => {
    for (const d of docs) {
      searchIndex.upsertDocument(d);
    }
  });
  results.push({
    engine: 'search-engine',
    operation: 'Build positional BM25F inverted index',
    dataset: '2,000 multi-field documents',
    durationMs: Number(idxBuild.durationMs.toFixed(2)),
    throughput: `${Math.round(2000 / Math.max(0.001, idxBuild.durationMs / 1000))} docs/s`,
    heapDeltaMb: idxBuild.heapDeltaMb,
    notes: `Vocabulary size: ${searchIndex.vocabularySize} unique terms`,
  });

  const exactQueryMs = medianMs(25, () => {
    searchIndex.search('corvina manifest container', { limit: 25, fuzzy: true });
  });
  results.push({
    engine: 'search-engine',
    operation: 'BM25F multi-term query (median of 25)',
    dataset: '2,000 documents',
    durationMs: exactQueryMs,
    throughput: `${Math.round(1000 / Math.max(0.001, exactQueryMs))} queries/s`,
    heapDeltaMb: 0,
    notes: 'Field-weighted BM25F scoring + snippet highlights',
  });

  const phraseQueryMs = medianMs(25, () => {
    searchIndex.search('"berth terminal customs"', { limit: 25, fuzzy: false });
  });
  results.push({
    engine: 'search-engine',
    operation: 'Exact positional phrase query (median of 25)',
    dataset: '2,000 documents',
    durationMs: phraseQueryMs,
    throughput: `${Math.round(1000 / Math.max(0.001, phraseQueryMs))} queries/s`,
    heapDeltaMb: 0,
    notes: 'Consecutive token position intersection',
  });

  const fuzzyQueryMs = medianMs(25, () => {
    searchIndex.search('albatros lindhollm', { limit: 25, fuzzy: true });
  });
  results.push({
    engine: 'search-engine',
    operation: 'Fuzzy Damerau-Levenshtein query (median of 25)',
    dataset: '2,000 documents',
    durationMs: fuzzyQueryMs,
    throughput: `${Math.round(1000 / Math.max(0.001, fuzzyQueryMs))} queries/s`,
    heapDeltaMb: 0,
    notes: 'Bounded edit distance <= 2 with length pre-filtering',
  });

  const upsertMs = medianMs(50, () => {
    searchIndex.upsertDocument({
      id: 'doc-live-update',
      fields: {
        title: 'Updated Telemetry Export',
        extractedText: 'Incremental update verifying transponder gap at Berth 7.',
        tags: 'telemetry verified',
      },
      metadata: {
        recordType: 'evidence',
        investigationId: 'inv-0',
      },
    });
  });
  results.push({
    engine: 'search-engine',
    operation: 'Incremental document upsert (median of 50)',
    dataset: '2,000-doc live index',
    durationMs: upsertMs,
    throughput: `${Math.round(1000 / Math.max(0.001, upsertMs))} upserts/s`,
    heapDeltaMb: 0,
    notes: 'In-place posting cleanup + re-insertion without full rebuild',
  });

  const suggestMs = medianMs(50, () => {
    searchIndex.suggest('trans', 8);
  });
  results.push({
    engine: 'search-engine',
    operation: 'Prefix autocomplete suggest (median of 50)',
    dataset: `${searchIndex.vocabularySize} terms`,
    durationMs: suggestMs,
    throughput: `${Math.round(1000 / Math.max(0.001, suggestMs))} calls/s`,
    heapDeltaMb: 0,
    notes: 'Document-frequency ranked suggestions',
  });

  // ---------------------------------------------------------------------------
  // 3. TIMELINE RECONSTRUCTION BENCHMARKS
  // ---------------------------------------------------------------------------
  const timezones = [
    'UTC',
    'Europe/Zurich',
    'America/New_York',
    'Asia/Tokyo',
    'UNSPECIFIED',
  ];
  const baseEpoch = Date.parse('2026-06-01T00:00:00Z');
  const timelineEvents: TimelineEventInput[] = Array.from({ length: 1500 }, (_, i) => {
    const startMs = baseEpoch + i * 27 * 60 * 1000;
    const endMs = startMs + ((i % 4) + 1) * 35 * 60 * 1000;
    const tz = timezones[i % timezones.length]!;
    return {
      id: `ev-${i}`,
      title: `Recorded Movement #${i}`,
      description: `Corridor telemetry checkpoint ${i}`,
      category: i % 2 === 0 ? 'movement' : 'communication',
      startTimestamp: i % 50 === 0 ? null : new Date(startMs).toISOString(),
      endTimestamp: i % 50 === 0 ? null : new Date(endMs).toISOString(),
      rawDateText: i % 50 === 0 ? 'Undated field note' : null,
      timezone: tz,
      timestampPrecision:
        i % 50 === 0 ? 'unknown' : i % 7 === 0 ? 'approximate' : 'exact',
      location:
        i % 3 === 0
          ? 'Port of Corvina Berth 7'
          : i % 3 === 1
            ? 'Geneva Terminal'
            : 'Sable Freeport',
      associatedEntityIds: [`ent-${i % 25}`],
      supportingEvidenceIds: [`evid-${i % 100}`],
    };
  });

  const tlBench = measure(() =>
    reconstructTimeline(timelineEvents, {
      displayTimeZone: 'UTC',
      groupBy: 'day',
      gapThresholdMs: 24 * 3600 * 1000,
    }),
  );
  results.push({
    engine: 'timeline-engine',
    operation: 'Full timeline reconstruction + anomaly sweep',
    dataset: '1,500 multi-timezone events',
    durationMs: Number(tlBench.durationMs.toFixed(2)),
    throughput: `${Math.round(1500 / Math.max(0.001, tlBench.durationMs / 1000))} events/s`,
    heapDeltaMb: tlBench.heapDeltaMb,
    notes: `${tlBench.result.overlaps.length} overlaps, ${tlBench.result.anomalies.length} anomalies, ${tlBench.result.laneCount} lanes`,
  });

  // ---------------------------------------------------------------------------
  // 4. CONTRADICTION DETECTION ENGINE BENCHMARKS
  // ---------------------------------------------------------------------------
  const contraInput: ContradictionAnalysisInput = {
    entities: Array.from({ length: 150 }, (_, i) => ({
      id: `ent-${i}`,
      entityType: i % 3 === 0 ? 'person' : i % 3 === 1 ? 'organization' : 'vehicle',
      name: i === 1 ? 'Henrik Lindholme' : i === 0 ? 'Henrik Lindholm' : `Entity Subject ${i}`,
      aliases: i % 10 === 0 ? [`Code-${i}`] : [],
      description: `Synthetic subject ${i}`,
      attributes: i % 15 === 0 ? { passport: `P-${i}`, role: 'Director' } : { role: 'Analyst' },
      linkedEvidenceIds: [`evid-${i % 250}`],
    })),
    events: timelineEvents.slice(0, 300).map((ev) => ({
      id: ev.id,
      title: ev.title,
      description: ev.description ?? '',
      category: ev.category,
      startTimestamp: ev.startTimestamp,
      endTimestamp: ev.endTimestamp,
      rawDateText: ev.rawDateText ?? null,
      timezone: ev.timezone,
      timestampPrecision: ev.timestampPrecision,
      location: ev.location ?? null,
      associatedEntityIds: ev.associatedEntityIds,
      supportingEvidenceIds: ev.supportingEvidenceIds,
      notes: '',
    })),
    evidence: Array.from({ length: 250 }, (_, i) => ({
      id: `evid-${i}`,
      title: `Evidence Record ${i}`,
      evidenceType: 'document',
      source: 'Benchmark Archive',
      originalFilename: `record-${i}.txt`,
      sha256Hash: i === 2 || i === 1 ? 'a'.repeat(64) : `${i.toString(16).padStart(64, '0')}`,
      description: `Source record ${i}`,
      notes: '',
      extractedTexts: [`Document ${i} references customs seal KCL-${4400 + (i % 20)}`],
    })),
    relationships: Array.from({ length: 300 }, (_, i) => ({
      id: `rel-${i}`,
      sourceEntityId: `ent-${i % 150}`,
      targetEntityId: `ent-${(i + 7) % 150}`,
      relationshipType: i === 5 ? 'CONTRADICTS' : i === 4 ? 'SUPPORTS' : 'CONNECTED_TO',
      directionality: 'directed',
      assessmentStatus: 'corroborated',
      description: `Edge ${i}`,
      supportingEvidenceIds: [`evid-${i % 250}`],
    })),
    notes: [],
    customRules: [
      {
        id: 'cr-1',
        name: 'Seal Mismatch Watch',
        description: 'Detect evidence citing KCL-4409 alongside customs clearance',
        ruleKind: 'keyword_cooccurrence_conflict',
        severity: 'medium',
        enabled: true,
        config: {
          termA: 'KCL-4409',
          termB: 'customs',
        },
        falsePositiveGuidance: 'Review original bill of lading.',
      },
    ],
  };

  const contraBench = measure(() => runContradictionAnalysis(contraInput));
  results.push({
    engine: 'contradiction-engine',
    operation: 'Deterministic scan (7 built-in + 1 custom rule)',
    dataset: '150 entities / 300 events / 250 evidence / 300 edges',
    durationMs: Number(contraBench.durationMs.toFixed(2)),
    throughput: `${contraBench.result.findings.length} explainable findings`,
    heapDeltaMb: contraBench.heapDeltaMb,
    notes: `${contraBench.result.rulesEvaluated} built-in + ${contraBench.result.customRulesEvaluated} custom rules`,
  });

  // ---------------------------------------------------------------------------
  // 5. EVIDENCE HASHING ENGINE (PURE TS FIPS 180-4 SHA-256)
  // ---------------------------------------------------------------------------
  const payloadBytes = new Uint8Array(10 * 1024 * 1024); // 10 MiB
  for (let i = 0; i < payloadBytes.length; i += 4096) {
    payloadBytes[i] = i & 0xff;
  }

  const shaBench = measure(() => {
    const hasher = new IncrementalSha256();
    const chunkSize = 64 * 1024;
    for (let offset = 0; offset < payloadBytes.length; offset += chunkSize) {
      hasher.update(
        payloadBytes.subarray(offset, Math.min(payloadBytes.length, offset + chunkSize)),
      );
    }
    return hasher.digestHex();
  });
  const mbPerSec = (10 / Math.max(0.001, shaBench.durationMs / 1000)).toFixed(1);
  results.push({
    engine: 'evidence-engine',
    operation: 'IncrementalSha256 chunked stream (64 KiB chunks)',
    dataset: '10 MiB binary buffer',
    durationMs: Number(shaBench.durationMs.toFixed(2)),
    throughput: `${mbPerSec} MiB/s`,
    heapDeltaMb: shaBench.heapDeltaMb,
    notes: `Pure TS FIPS 180-4 digest prefix: ${shaBench.result.slice(0, 12)}…`,
  });

  // ---------------------------------------------------------------------------
  // 6. REPORT ASSEMBLY + CUSTOM PDF 1.4 GENERATION
  // ---------------------------------------------------------------------------
  const smallGraph = buildSyntheticGraph(60, 140, 303);
  const nowIso = '2026-06-15T12:00:00.000Z';

  const reportBuild = measure(() =>
    buildInvestigationReport({
      reportId: 'bench-report-001',
      generatedAt: nowIso,
      generatedBy: {
        id: 'u-bench',
        displayName: 'Benchmark Runner',
        email: 'bench@obscura.local',
      },
      investigation: {
        id: 'bench-inv',
        title: 'Benchmark Stress Dossier — Corridor Audit',
        description: 'Synthetic 100-evidence dossier benchmark.',
        objectives: 'Measure end-to-end dossier assembly and PDF binary layout performance.',
        category: 'osint_research',
        status: 'active',
        priority: 'high',
        progress: 75,
        isDemo: true,
        ownerId: 'u-bench',
        ownerName: 'Benchmark Runner',
        tags: [
          { id: 't-1', name: 'benchmark', color: '#5B8DEF' },
          { id: 't-2', name: 'synthetic', color: '#8B7CF6' },
        ],
        evidenceCount: 100,
        entityCount: 60,
        eventCount: 80,
        noteCount: 8,
        hypothesisCount: 4,
        unresolvedInconsistencyCount: 15,
        notes: Array.from({ length: 8 }, (_, i) => ({
          id: `note-${i}`,
          investigationId: 'bench-inv',
          authorId: 'u-bench',
          authorName: 'Benchmark Runner',
          title: `Analyst Note ${i + 1}`,
          content: 'Detailed structured investigator note separating sourced claims from analysis.',
          epistemicLabel: i % 2 === 0 ? 'observation' : 'inference',
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
        recentActivity: [],
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: nowIso,
        archivedAt: null,
      },
      evidence: Array.from({ length: 100 }, (_, i) => ({
        id: `evid-${i}`,
        title: `Evidence Artifact #${i + 1}`,
        evidenceType: 'document',
        source: 'Benchmark Vault',
        originalFilename: `artifact-${i + 1}.pdf`,
        fileSize: 24576 + i * 128,
        mimeType: 'application/pdf',
        sha256Hash: `${i.toString(16).padStart(64, '0')}`,
        importedAt: '2026-06-02T09:00:00.000Z',
        processingStatus: 'completed',
        description: 'Synthetic evidence metadata record for report generation stress testing.',
        extractedExcerpt: 'Extracted manifest record referencing container berth assignment.',
      })),
      entities: smallGraph.getNodes().map((n) => ({
        id: n.id,
        investigationId: 'bench-inv',
        investigationTitle: 'Benchmark Stress Dossier — Corridor Audit',
        entityType: n.entityType,
        name: n.name,
        aliases: [...(n.aliases ?? [])],
        description: 'Benchmark entity description.',
        attributes: {},
        sourceReliability: 'unassessed',
        confidence: n.confidence ?? 'medium',
        pinned: false,
        graphX: null,
        graphY: null,
        tags: [],
        degree: smallGraph.getNeighbors(n.id, false).length,
        linkedEvidenceCount: 1,
        linkedEvidenceIds: ['evid-0'],
        createdBy: 'u-bench',
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      relationships: smallGraph.getEdges().map((e) => ({
        id: e.id,
        investigationId: 'bench-inv',
        sourceEntityId: e.sourceEntityId,
        sourceEntityName: smallGraph.getNode(e.sourceEntityId)?.name ?? e.sourceEntityId,
        sourceEntityType: smallGraph.getNode(e.sourceEntityId)?.entityType ?? 'person',
        targetEntityId: e.targetEntityId,
        targetEntityName: smallGraph.getNode(e.targetEntityId)?.name ?? e.targetEntityId,
        targetEntityType: smallGraph.getNode(e.targetEntityId)?.entityType ?? 'person',
        relationshipType: e.relationshipType,
        directionality: e.directionality,
        description: 'Corroborated synthetic relationship.',
        notes: '',
        confidence: 'medium',
        assessmentStatus: 'corroborated',
        provenance: {},
        supportingEvidenceIds: ['evid-0', 'evid-1'],
        supportingEvidence: [],
        createdBy: 'u-bench',
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      events: timelineEvents.slice(0, 80).map((ev) => ({
        id: ev.id,
        investigationId: 'bench-inv',
        investigationTitle: 'Benchmark Stress Dossier — Corridor Audit',
        title: ev.title,
        description: ev.description ?? '',
        category: ev.category,
        startTimestamp: ev.startTimestamp,
        endTimestamp: ev.endTimestamp,
        rawDateText: ev.rawDateText ?? null,
        timezone: ev.timezone,
        timestampPrecision: ev.timestampPrecision,
        location: ev.location ?? null,
        sourceReliability: 'unassessed',
        confidence: 'medium',
        notes: '',
        associatedEntityIds: ['n-0'],
        associatedEntities: [{ id: 'n-0', name: 'Subject 0 Corridor', entityType: 'person', description: '' }],
        supportingEvidenceIds: ['evid-0'],
        supportingEvidence: [],
        createdBy: 'u-bench',
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      inconsistencies: contraBench.result.findings.slice(0, 20).map((f, idx) => ({
        id: `inc-${idx}`,
        investigationId: 'bench-inv',
        investigationTitle: 'Benchmark Stress Dossier — Corridor Audit',
        fingerprint: f.fingerprint,
        ruleId: f.ruleId,
        ruleName: f.ruleName,
        severity: f.severity,
        status: idx % 3 === 0 ? 'confirmed' : 'unresolved',
        summary: f.summary,
        explanation: f.explanation,
        falsePositiveConsiderations: f.falsePositiveConsiderations,
        affectedRecords: [...f.affectedRecords],
        differingFields: [...f.differingFields],
        supportingEvidenceIds: [...f.supportingEvidenceIds],
        supportingEvidence: [],
        reviewNotes: '',
        reviewedBy: null,
        reviewedByName: null,
        reviewedAt: null,
        detectedAt: nowIso,
      })),
      hypotheses: Array.from({ length: 4 }, (_, i) => ({
        id: `hyp-${i}`,
        investigationId: 'bench-inv',
        investigationTitle: 'Benchmark Stress Dossier — Corridor Audit',
        title: `Competing Hypothesis H${i + 1}`,
        description: 'Structured hypothesis under evaluation.',
        status: i === 0 ? 'under_review' : 'challenged',
        epistemicCategory: 'hypothesis',
        assumptions: ['Timestamp clocks within 5s tolerance'],
        unresolvedQuestions: [`Verify secondary witness statement #${i + 1}`],
        investigatorAssessment: 'Preliminary assessment pending additional logs.',
        relatedEntityIds: ['n-0'],
        relatedEntities: [],
        relatedEventIds: ['ev-0'],
        relatedEvents: [],
        evidenceLinks: [
          {
            evidenceId: 'evid-0',
            title: 'Evidence Artifact #1',
            evidenceType: 'document',
            originalFilename: 'artifact-1.pdf',
            stance: i === 0 ? 'supports' : 'contradicts',
            notes: '',
            createdBy: 'u-bench',
            createdByName: 'Benchmark Runner',
            createdAt: nowIso,
          },
          {
            evidenceId: 'evid-1',
            title: 'Evidence Artifact #2',
            evidenceType: 'document',
            originalFilename: 'artifact-2.pdf',
            stance: 'contextual',
            notes: '',
            createdBy: 'u-bench',
            createdByName: 'Benchmark Runner',
            createdAt: nowIso,
          },
        ],
        revisionHistory: [],
        createdBy: 'u-bench',
        createdByName: 'Benchmark Runner',
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      auditEvents: Array.from({ length: 10 }, (_, i) => ({
        id: `aud-${i}`,
        investigationId: 'bench-inv',
        investigationTitle: 'Benchmark Stress Dossier — Corridor Audit',
        actorId: 'u-bench',
        actorName: 'Benchmark Runner',
        actionType: 'evidence.imported',
        targetType: 'evidence',
        targetId: `evid-${i}`,
        beforeState: null,
        afterState: null,
        metadata: {},
        createdAt: nowIso,
      })),
      totalAuditCount: 420,
    }),
  );

  const pdfRender = measure(() => renderReportToPdf(reportBuild.result));
  const pdfText = new TextDecoder('latin1').decode(pdfRender.result);
  const pageMatches = pdfText.match(/\/Type \/Page\b/g);
  const pageCount = pageMatches ? pageMatches.length : 0;

  results.push({
    engine: 'report-engine',
    operation: 'Dossier assembly + PDF 1.4 binary rendering',
    dataset: '100 evidence / 60 entities / 140 edges / 80 events',
    durationMs: Number((reportBuild.durationMs + pdfRender.durationMs).toFixed(2)),
    throughput: `${pageCount} pages (${(pdfRender.result.byteLength / 1024).toFixed(1)} KiB PDF)`,
    heapDeltaMb: Number((reportBuild.heapDeltaMb + pdfRender.heapDeltaMb).toFixed(2)),
    notes: `Assembly ${reportBuild.durationMs.toFixed(1)}ms + PDF writer ${pdfRender.durationMs.toFixed(1)}ms`,
  });

  return results;
}

const rows = runAllBenchmarks();
console.log(
  JSON.stringify(
    {
      runtime: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        timestamp: new Date().toISOString(),
      },
      benchmarks: rows,
    },
    null,
    2,
  ),
);
