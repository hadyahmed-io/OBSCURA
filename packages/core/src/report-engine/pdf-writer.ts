import {
  EPISTEMIC_LABELS,
  type InvestigationReportDocument,
  type ReportSectionSelection,
} from '@obscura/shared';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 46;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 52;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

type PdfFontKey = 'F1' | 'F2' | 'F3'; // Helvetica, Helvetica-Bold, Courier

/**
 * Normalizes Unicode punctuation to clean WinAnsi ASCII so standard PDF Type1 fonts
 * always render crisp, searchable text with zero garbled multi-byte characters.
 */
function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u00B7/g, '|')
    .replace(/\u2022/g, '-')
    .replace(/\r?\n/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteral(str: string): string {
  return sanitizePdfText(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function approxCharWidth(font: PdfFontKey, size: number): number {
  if (font === 'F3') return size * 0.6;
  if (font === 'F2') return size * 0.54;
  return size * 0.51;
}

function wrapText(text: string, font: PdfFontKey, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [''];
  const maxChars = Math.max(12, Math.floor(maxWidth / approxCharWidth(font, size)));
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

class PdfLayoutBuilder {
  private readonly pages: string[][] = [];
  private ops: string[] = [];
  private cursorY = PAGE_H - MARGIN_TOP;

  constructor(
    private readonly runningHeaderLeft: string,
    private readonly runningHeaderRight: string,
  ) {
    this.startPage(true);
  }

  private startPage(isFirst: boolean): void {
    this.ops = [];
    this.pages.push(this.ops);
    this.cursorY = PAGE_H - MARGIN_TOP;

    if (!isFirst) {
      // Subtle top running header on continuation pages
      this.drawText(this.runningHeaderLeft, MARGIN_X, PAGE_H - 30, 'F3', 7.5, [0.42, 0.48, 0.57]);
      this.drawText(
        this.runningHeaderRight,
        PAGE_W - MARGIN_X - this.runningHeaderRight.length * 4.5,
        PAGE_H - 30,
        'F3',
        7.5,
        [0.42, 0.48, 0.57],
      );
      this.drawRule(MARGIN_X, PAGE_H - 36, CONTENT_W, [0.82, 0.85, 0.9]);
      this.cursorY = PAGE_H - 52;
    }
  }

  ensureSpace(requiredPt: number): void {
    if (this.cursorY - requiredPt < MARGIN_BOTTOM) {
      this.startPage(false);
    }
  }

  drawRect(
    x: number,
    yBottom: number,
    w: number,
    h: number,
    fillRgb: [number, number, number],
    strokeRgb?: [number, number, number],
  ): void {
    this.ops.push(
      `q ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ` +
        (strokeRgb
          ? `${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG 0.6 w `
          : '') +
        `${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${
          strokeRgb ? 'B' : 'f'
        } Q`,
    );
  }

  drawRule(x: number, y: number, w: number, rgb: [number, number, number]): void {
    this.ops.push(
      `q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG 0.6 w ` +
        `${x.toFixed(2)} ${y.toFixed(2)} m ${(x + w).toFixed(2)} ${y.toFixed(2)} l S Q`,
    );
  }

  drawText(
    text: string,
    x: number,
    y: number,
    font: PdfFontKey,
    size: number,
    rgb: [number, number, number] = [0.1, 0.13, 0.18],
  ): void {
    const escaped = escapePdfLiteral(text);
    this.ops.push(
      `BT /${font} ${size.toFixed(1)} Tf ` +
        `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ` +
        `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escaped}) Tj ET`,
    );
  }

  addCoverHeader(report: InvestigationReportDocument): void {
    const bandH = report.fictionalDemoNotice ? 106 : 84;
    const bandBottom = PAGE_H - MARGIN_TOP - bandH + 14;
    this.drawRect(MARGIN_X, bandBottom, CONTENT_W, bandH, [0.06, 0.08, 0.12]);
    this.drawRect(MARGIN_X, bandBottom, 4, bandH, [0.36, 0.55, 0.94]);

    let y = bandBottom + bandH - 18;
    this.drawText(
      'OBSCURA  |  DIGITAL INVESTIGATION & INTELLIGENCE DOSSIER',
      MARGIN_X + 14,
      y,
      'F3',
      8,
      [0.55, 0.7, 0.97],
    );
    y -= 20;

    const titleLines = wrapText(report.summary.title, 'F2', 14, CONTENT_W - 28).slice(0, 2);
    for (const line of titleLines) {
      this.drawText(line, MARGIN_X + 14, y, 'F2', 14, [0.95, 0.97, 0.99]);
      y -= 17;
    }

    const metaLine = `Report ID: ${report.reportId.slice(0, 8)}  |  Status: ${report.summary.status.toUpperCase()}  |  Priority: ${report.summary.priority.toUpperCase()}  |  Generated: ${report.generatedAt}`;
    this.drawText(metaLine, MARGIN_X + 14, y - 2, 'F3', 7.5, [0.7, 0.76, 0.84]);

    if (report.fictionalDemoNotice) {
      this.drawRect(MARGIN_X + 14, bandBottom + 8, CONTENT_W - 28, 16, [0.35, 0.25, 0.08]);
      this.drawText(
        'FICTIONAL DEMONSTRATION DATA - NOT A REAL INVESTIGATION',
        MARGIN_X + 20,
        bandBottom + 13,
        'F2',
        7.5,
        [0.98, 0.85, 0.52],
      );
    }

    this.cursorY = bandBottom - 14;
  }

  addCallout(
    title: string,
    body: string,
    fillRgb: [number, number, number],
    borderRgb: [number, number, number],
    titleRgb: [number, number, number],
  ): void {
    const lines = wrapText(body, 'F1', 8.5, CONTENT_W - 20);
    const boxH = 18 + lines.length * 11.5 + 8;
    this.ensureSpace(boxH + 8);
    const boxBottom = this.cursorY - boxH;
    this.drawRect(MARGIN_X, boxBottom, CONTENT_W, boxH, fillRgb, borderRgb);
    this.drawText(title, MARGIN_X + 10, this.cursorY - 14, 'F2', 8.5, titleRgb);
    let y = this.cursorY - 26;
    for (const line of lines) {
      this.drawText(line, MARGIN_X + 10, y, 'F1', 8.5, [0.16, 0.2, 0.27]);
      y -= 11.5;
    }
    this.cursorY = boxBottom - 10;
  }

  addSectionHeading(numberLabel: string, title: string, epistemicTag?: string): void {
    this.ensureSpace(34);
    this.cursorY -= 6;
    this.drawRect(MARGIN_X, this.cursorY - 15, 3, 15, [0.36, 0.55, 0.94]);
    this.drawText(`${numberLabel}. ${title}`, MARGIN_X + 10, this.cursorY - 12, 'F2', 11.5, [
      0.08,
      0.11,
      0.17,
    ]);
    if (epistemicTag) {
      const tagW = epistemicTag.length * 4.6 + 10;
      this.drawRect(
        PAGE_W - MARGIN_X - tagW,
        this.cursorY - 15,
        tagW,
        13,
        [0.92, 0.94, 0.98],
        [0.74, 0.8, 0.9],
      );
      this.drawText(
        epistemicTag,
        PAGE_W - MARGIN_X - tagW + 5,
        this.cursorY - 11.5,
        'F3',
        7,
        [0.2, 0.32, 0.52],
      );
    }
    this.drawRule(MARGIN_X, this.cursorY - 19, CONTENT_W, [0.83, 0.86, 0.91]);
    this.cursorY -= 29;
  }

  addSubHeading(text: string): void {
    this.ensureSpace(18);
    this.drawText(text, MARGIN_X, this.cursorY - 10, 'F2', 9.5, [0.15, 0.2, 0.28]);
    this.cursorY -= 16;
  }

  addParagraph(
    text: string,
    options: { font?: PdfFontKey; size?: number; indent?: number; rgb?: [number, number, number] } = {},
  ): void {
    const font = options.font ?? 'F1';
    const size = options.size ?? 9;
    const indent = options.indent ?? 0;
    const rgb = options.rgb ?? [0.14, 0.18, 0.24];
    const lineHeight = size + 3.5;
    const lines = wrapText(text, font, size, CONTENT_W - indent);

    for (const line of lines) {
      this.ensureSpace(lineHeight + 2);
      this.drawText(line, MARGIN_X + indent, this.cursorY - size, font, size, rgb);
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 4;
  }

  addBullet(text: string, indent = 10): void {
    const lines = wrapText(text, 'F1', 8.8, CONTENT_W - indent - 10);
    const lineHeight = 12;
    for (let i = 0; i < lines.length; i += 1) {
      this.ensureSpace(lineHeight + 2);
      if (i === 0) {
        this.drawText('-', MARGIN_X + indent, this.cursorY - 8.8, 'F2', 8.8, [0.36, 0.55, 0.94]);
      }
      this.drawText(lines[i]!, MARGIN_X + indent + 9, this.cursorY - 8.8, 'F1', 8.8, [
        0.14,
        0.18,
        0.24,
      ]);
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 2;
  }

  addKeyValueGrid(pairs: Array<[string, string]>): void {
    const colW = CONTENT_W / 2;
    for (let i = 0; i < pairs.length; i += 2) {
      this.ensureSpace(16);
      const left = pairs[i]!;
      const right = pairs[i + 1];

      this.drawText(`${left[0]}:`, MARGIN_X, this.cursorY - 9, 'F2', 8.5, [0.35, 0.41, 0.5]);
      this.drawText(left[1], MARGIN_X + 92, this.cursorY - 9, 'F3', 8.2, [0.1, 0.13, 0.18]);

      if (right) {
        this.drawText(`${right[0]}:`, MARGIN_X + colW, this.cursorY - 9, 'F2', 8.5, [
          0.35,
          0.41,
          0.5,
        ]);
        this.drawText(right[1], MARGIN_X + colW + 92, this.cursorY - 9, 'F3', 8.2, [
          0.1,
          0.13,
          0.18,
        ]);
      }
      this.cursorY -= 14;
    }
    this.cursorY -= 6;
  }

  addRecordCard(header: string, badge: string, lines: string[]): void {
    const wrappedBody: string[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      wrappedBody.push(...wrapText(line, 'F1', 8.3, CONTENT_W - 18));
    }
    const estHeight = 20 + wrappedBody.length * 11 + 8;
    if (estHeight < PAGE_H - MARGIN_TOP - MARGIN_BOTTOM) {
      this.ensureSpace(estHeight + 6);
    } else {
      this.ensureSpace(34);
    }

    const startY = this.cursorY;
    this.drawRect(MARGIN_X, startY - 16, CONTENT_W, 16, [0.94, 0.96, 0.98], [0.84, 0.87, 0.92]);
    this.drawText(
      wrapText(header, 'F2', 8.5, CONTENT_W - 115)[0] ?? header,
      MARGIN_X + 6,
      startY - 11.5,
      'F2',
      8.5,
      [0.09, 0.12, 0.18],
    );
    const badgeTrim = badge.slice(0, 26);
    this.drawText(
      badgeTrim,
      PAGE_W - MARGIN_X - badgeTrim.length * 4.5 - 6,
      startY - 11.5,
      'F3',
      7.2,
      [0.24, 0.34, 0.52],
    );
    this.cursorY = startY - 20;

    for (const line of wrappedBody) {
      this.ensureSpace(12);
      this.drawText(line, MARGIN_X + 8, this.cursorY - 8.3, 'F1', 8.3, [0.16, 0.2, 0.26]);
      this.cursorY -= 11;
    }
    this.cursorY -= 6;
  }

  /**
   * Serializes all laid-out pages into a standards-compliant PDF 1.4 binary buffer
   * with running page footers and a byte-accurate cross-reference (xref) table.
   */
  toPdfBytes(reportId: string): Uint8Array {
    const totalPages = this.pages.length;

    // Stamp page footers onto every page before serializing objects
    for (let idx = 0; idx < totalPages; idx += 1) {
      const pageOps = this.pages[idx]!;
      const footerLeft = `OBSCURA Forensic Intelligence Report  |  ID ${reportId.slice(0, 8)}`;
      const footerRight = `Page ${idx + 1} of ${totalPages}`;
      pageOps.push(
        `q 0.820 0.850 0.900 RG 0.5 w ${MARGIN_X.toFixed(2)} 38.00 m ${(PAGE_W - MARGIN_X).toFixed(2)} 38.00 l S Q`,
      );
      pageOps.push(
        `BT /F3 7.5 Tf 0.450 0.500 0.580 rg 1 0 0 1 ${MARGIN_X.toFixed(2)} 26.00 Tm (${escapePdfLiteral(footerLeft)}) Tj ET`,
      );
      pageOps.push(
        `BT /F3 7.5 Tf 0.450 0.500 0.580 rg 1 0 0 1 ${(PAGE_W - MARGIN_X - footerRight.length * 4.6).toFixed(2)} 26.00 Tm (${escapePdfLiteral(footerRight)}) Tj ET`,
      );
    }

    // Object numbering:
    // 1 = Catalog, 2 = Pages, 3 = F1 (Helvetica), 4 = F2 (Helvetica-Bold), 5 = F3 (Courier)
    // For each page i: (6 + 2*i) = Page dict, (7 + 2*i) = Content stream
    const objects: string[] = [];
    const pageObjIds: number[] = [];
    for (let i = 0; i < totalPages; i += 1) {
      pageObjIds.push(6 + i * 2);
    }

    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push(
      `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`,
    );
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objects.push(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    );
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

    const encoder = new TextEncoder();

    for (let i = 0; i < totalPages; i += 1) {
      const contentObjId = 7 + i * 2;
      const streamBody = this.pages[i]!.join('\n');
      const streamByteLength = encoder.encode(streamBody).byteLength;

      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentObjId} 0 R >>`,
      );
      objects.push(`<< /Length ${streamByteLength} >>\nstream\n${streamBody}\nendstream`);
    }

    const chunks: Uint8Array[] = [];
    const pushStr = (s: string) => {
      const b = encoder.encode(s);
      chunks.push(b);
      return b.byteLength;
    };

    let offset = 0;
    offset += pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    const offsets: number[] = [0]; // Object 0 free entry
    for (let i = 0; i < objects.length; i += 1) {
      offsets.push(offset);
      offset += pushStr(`${i + 1} 0 obj\n${objects[i]!}\nendobj\n`);
    }

    const xrefOffset = offset;
    pushStr(`xref\n0 ${objects.length + 1}\n`);
    pushStr('0000000000 65535 f \n');
    for (let i = 1; i <= objects.length; i += 1) {
      pushStr(`${String(offsets[i]!).padStart(10, '0')} 00000 n \n`);
    }

    pushStr(
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    );

    const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      out.set(chunk, pos);
      pos += chunk.byteLength;
    }
    return out;
  }
}

const DEFAULT_SECTIONS: ReportSectionSelection = {
  includeEvidenceInventory: true,
  includeEntities: true,
  includeRelationships: true,
  includeTimeline: true,
  includeInconsistencies: true,
  includeHypotheses: true,
  includeAnalystNotes: true,
  includeAuditSummary: true,
};

/**
 * Renders a structured InvestigationReportDocument into a valid, multi-page A4 PDF 1.4 dossier.
 */
export function renderReportToPdf(
  report: InvestigationReportDocument,
  selection: Partial<ReportSectionSelection> = {},
): Uint8Array {
  const opts: ReportSectionSelection = { ...DEFAULT_SECTIONS, ...selection };
  const builder = new PdfLayoutBuilder(
    `OBSCURA DOSSIER  |  ${report.summary.title.slice(0, 48)}`,
    report.summary.isDemo ? 'FICTIONAL DEMO' : `CASE ${report.summary.investigationId.slice(0, 8)}`,
  );

  builder.addCoverHeader(report);

  builder.addCallout(
    'EPISTEMIC INTEGRITY & PROVENANCE NOTICE',
    report.epistemicClassificationNotice,
    [0.94, 0.96, 0.99],
    [0.64, 0.75, 0.93],
    [0.14, 0.28, 0.54],
  );

  if (report.fictionalDemoNotice) {
    builder.addCallout(
      'FICTIONAL DEMONSTRATION NOTICE',
      report.fictionalDemoNotice,
      [0.99, 0.96, 0.89],
      [0.85, 0.65, 0.28],
      [0.54, 0.36, 0.06],
    );
  }

  let sectionNum = 1;

  // 1. Investigation Summary & Scope
  builder.addSectionHeading(String(sectionNum++), 'Investigation Summary, Scope & Objectives');
  builder.addKeyValueGrid([
    ['Lead Investigator', report.summary.ownerName],
    ['Prepared By', `${report.generatedBy.displayName} (${report.generatedBy.email})`],
    ['Category', report.summary.category],
    ['Status / Priority', `${report.summary.status} / ${report.summary.priority}`],
    ['Evidence Items', String(report.summary.counts.evidence)],
    ['Entities / Edges', `${report.summary.counts.entities} / ${report.summary.counts.relationships}`],
    ['Timeline Events', String(report.summary.counts.events)],
    [
      'Inconsistencies',
      `${report.summary.counts.inconsistencies} (${report.summary.counts.unresolvedInconsistencies} unresolved)`,
    ],
    ['Hypotheses', String(report.summary.counts.hypotheses)],
    ['Audit Entries', String(report.summary.counts.auditEvents)],
  ]);

  builder.addSubHeading('Case Description & Scope');
  builder.addParagraph(report.scopeAndObjectives.description);
  builder.addSubHeading('Investigative Objectives');
  builder.addParagraph(report.scopeAndObjectives.objectives);
  if (report.summary.tags.length > 0) {
    builder.addParagraph(`Tags: ${report.summary.tags.map((t) => `#${t}`).join(', ')}`, {
      font: 'F3',
      size: 8.2,
    });
  }

  // 2. Evidence Inventory
  if (opts.includeEvidenceInventory) {
    builder.addSectionHeading(String(sectionNum++), 'Evidence Inventory', 'SOURCED RECORDS');
    if (report.sourcedRecords.evidenceInventory.length === 0) {
      builder.addParagraph('No evidence records have been imported into this investigation.');
    } else {
      for (const ev of report.sourcedRecords.evidenceInventory) {
        builder.addRecordCard(`[${ev.refCode}] ${ev.title}`, ev.evidenceType.toUpperCase(), [
          `Source: ${ev.source}  |  File: ${ev.originalFilename ?? 'Manual Record'}  |  Status: ${ev.processingStatus}`,
          ev.sha256Hash ? `SHA-256: ${ev.sha256Hash}` : 'SHA-256: N/A (metadata-only record)',
          ev.description ? `Description: ${ev.description}` : '',
          ev.extractedExcerpt ? `Extracted Excerpt: ${ev.extractedExcerpt}` : '',
        ]);
      }
    }
  }

  // 3. Important Entities
  if (opts.includeEntities) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Important Entities (Ranked by Centrality)',
      'SOURCED RECORDS',
    );
    if (report.sourcedRecords.entities.length === 0) {
      builder.addParagraph('No entities recorded.');
    } else {
      for (const ent of report.sourcedRecords.entities) {
        const attrPairs = Object.entries(ent.attributes)
          .slice(0, 6)
          .map(([k, v]) => `${k}=${String(v)}`)
          .join(', ');
        builder.addRecordCard(
          `${ent.name}${ent.aliases.length ? ` (aka ${ent.aliases.join(', ')})` : ''}`,
          `${ent.entityType.toUpperCase()} | DEG ${ent.degreeCentrality}`,
          [
            `Confidence: ${ent.confidence}  |  Source Reliability: ${ent.sourceReliability}  |  Betweenness: ${ent.betweennessCentrality}`,
            ent.description ? `Summary: ${ent.description}` : '',
            attrPairs ? `Attributes: ${attrPairs}` : '',
            ent.supportingEvidenceRefs.length > 0
              ? `Evidence Citations: ${ent.supportingEvidenceRefs.join(', ')}`
              : 'Evidence Citations: None linked',
          ],
        );
      }
    }
  }

  // 4. Relationship Analysis
  if (opts.includeRelationships) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Relationship & Network Analysis',
      'STRUCTURAL METRICS',
    );
    const gs = report.analyticalFindings.graphSummary;
    builder.addKeyValueGrid([
      ['Nodes / Edges', `${gs.nodeCount} / ${gs.edgeCount}`],
      ['Connected Components', String(gs.connectedComponents)],
      ['Detected Cycles', String(gs.cycleCount)],
      [
        'Top Hubs',
        gs.topCentralEntities.map((h) => `${h.name} (${h.degree})`).join(', ') || 'None',
      ],
    ]);
    builder.addParagraph(gs.epistemicNote, { font: 'F1', size: 8.3, rgb: [0.32, 0.38, 0.46] });

    if (report.sourcedRecords.relationships.length === 0) {
      builder.addParagraph('No typed relationships recorded.');
    } else {
      for (const rel of report.sourcedRecords.relationships) {
        const arrow = rel.directionality === 'directed' ? '->' : '<->';
        builder.addBullet(
          `${rel.sourceEntityName} ${arrow} [${rel.relationshipType}] ${arrow} ${rel.targetEntityName} ` +
            `(Assessment: ${rel.assessmentStatus}; Confidence: ${rel.confidence}; Evidence: ${
              rel.supportingEvidenceRefs.join(', ') || 'None'
            })${rel.description ? ` - ${rel.description}` : ''}`,
        );
      }
    }
  }

  // 5. Timeline Reconstruction
  if (opts.includeTimeline) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Timeline Reconstruction',
      'TEMPORAL ANALYSIS',
    );
    const tl = report.sourcedRecords.timeline;
    builder.addKeyValueGrid([
      ['Anchored / Unanchored', `${tl.anchoredCount} / ${tl.unanchoredCount}`],
      ['Established / Estimated', `${tl.establishedOrderCount} / ${tl.estimatedOrderCount}`],
    ]);
    if (tl.anomalySummaries.length > 0) {
      builder.addSubHeading('Temporal Anomalies Detected');
      for (const summary of tl.anomalySummaries) builder.addBullet(summary);
    }
    if (tl.events.length === 0) {
      builder.addParagraph('No timeline events recorded.');
    } else {
      for (const ev of tl.events) {
        builder.addRecordCard(
          `${ev.displayTimestamp}  -  ${ev.title}`,
          `${ev.orderingStatus.toUpperCase()} | ${ev.category.toUpperCase()}`,
          [
            `Timezone: ${ev.timezone}  |  Precision: ${ev.timestampPrecision}  |  Location: ${ev.location ?? 'Unspecified'}`,
            ev.description ? `Details: ${ev.description}` : '',
            ev.associatedEntityNames.length > 0
              ? `Entities: ${ev.associatedEntityNames.join(', ')}`
              : '',
            `Evidence Citations: ${ev.supportingEvidenceRefs.join(', ') || 'None'}`,
          ],
        );
      }
    }
  }

  // 6. Detected Inconsistencies
  if (opts.includeInconsistencies) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Detected Inconsistencies & Analyst Triage',
      'ANALYTICAL FINDINGS',
    );
    if (report.analyticalFindings.inconsistencies.length === 0) {
      builder.addParagraph(
        'No inconsistencies are currently recorded. Run Contradiction Analysis inside OBSCURA to scan this case.',
      );
    } else {
      for (const inc of report.analyticalFindings.inconsistencies) {
        const diffLines = inc.differingFields.map(
          (d) => `Diff [${d.field}]: ${d.recordALabel}="${d.valueA}" vs ${d.recordBLabel}="${d.valueB}"`,
        );
        builder.addRecordCard(
          inc.summary,
          `${inc.severity.toUpperCase()} | ${inc.status.toUpperCase()}`,
          [
            `Rule: ${inc.ruleName} (${inc.ruleId})`,
            `Explanation: ${inc.explanation}`,
            ...diffLines,
            inc.falsePositiveConsiderations
              ? `False-Positive Guidance: ${inc.falsePositiveConsiderations}`
              : '',
            `Supporting Evidence: ${inc.supportingEvidenceRefs.join(', ') || 'None'}`,
            inc.reviewNotes
              ? `Analyst Review (${inc.reviewedByName ?? 'Investigator'}): ${inc.reviewNotes}`
              : 'Analyst Review: Pending review',
          ],
        );
      }
    }
  }

  // 7. Investigative Hypotheses
  if (opts.includeHypotheses) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Competing Investigative Hypotheses',
      'ANALYST INTERPRETATIONS',
    );
    const ms = report.analystInterpretations.competingMatrixSummary;
    builder.addParagraph(
      `ACH Matrix Summary: ${ms.comparedHypothesesCount} hypothesis(es), ${ms.mappedEvidenceCount} mapped evidence item(s), ${ms.diagnosticEvidenceCount} diagnostic item(s), ${ms.sharedConsistentCount} shared consistent item(s). ${ms.epistemicNotice}`,
      { size: 8.5, rgb: [0.22, 0.28, 0.38] },
    );

    if (report.analystInterpretations.hypotheses.length === 0) {
      builder.addParagraph('No structured hypotheses recorded.');
    } else {
      for (const hyp of report.analystInterpretations.hypotheses) {
        builder.addRecordCard(
          hyp.title,
          `${hyp.epistemicCategory.toUpperCase()} | ${hyp.status.toUpperCase()}`,
          [
            `Structural Balance: ${hyp.balanceLabel}  |  Revisions: v${hyp.revisionCount}`,
            hyp.description ? `Proposition: ${hyp.description}` : '',
            hyp.supportingEvidence.length > 0
              ? `Supporting Evidence: ${hyp.supportingEvidence.map((e) => `[${e.refCode}] ${e.title}`).join('; ')}`
              : 'Supporting Evidence: None',
            hyp.contradictingEvidence.length > 0
              ? `Contradicting Evidence: ${hyp.contradictingEvidence.map((e) => `[${e.refCode}] ${e.title}`).join('; ')}`
              : 'Contradicting Evidence: None',
            hyp.assumptions.length > 0 ? `Assumptions: ${hyp.assumptions.join('; ')}` : '',
            hyp.unresolvedQuestions.length > 0
              ? `Open Questions: ${hyp.unresolvedQuestions.join('; ')}`
              : '',
            hyp.investigatorAssessment
              ? `Investigator Assessment: ${hyp.investigatorAssessment}`
              : '',
          ],
        );
      }
    }
  }

  // 8. Analyst Notes Segregated by Epistemic Label
  if (opts.includeAnalystNotes) {
    builder.addSectionHeading(
      String(sectionNum++),
      'Supporting Analyst Notes (By Epistemic Class)',
      'ANALYST INTERPRETATIONS',
    );
    let anyNote = false;
    for (const label of EPISTEMIC_LABELS) {
      const notes = report.analystInterpretations.notesByEpistemicLabel[label];
      if (!notes || notes.length === 0) continue;
      anyNote = true;
      builder.addSubHeading(`Epistemic Class: ${label.replace('_', ' ').toUpperCase()} (${notes.length})`);
      for (const note of notes) {
        builder.addRecordCard(note.title, label.toUpperCase(), [
          `Author: ${note.authorName}  |  Updated: ${note.updatedAt}`,
          note.content,
        ]);
      }
    }
    if (!anyNote) {
      builder.addParagraph('No analyst notes recorded for this investigation.');
    }
  }

  // 9. Unresolved Questions
  builder.addSectionHeading(String(sectionNum++), 'Unresolved Questions & Open Leads');
  if (report.unresolvedQuestions.length === 0) {
    builder.addParagraph('No unresolved questions or unanchored leads remain open.');
  } else {
    for (const q of report.unresolvedQuestions) {
      builder.addBullet(`[${q.source.toUpperCase()} | ${q.sourceTitle}] ${q.question}`);
    }
  }

  // 10. Audit Summary
  if (opts.includeAuditSummary) {
    builder.addSectionHeading(String(sectionNum++), 'Audit Trail Summary', 'PROVENANCE');
    builder.addParagraph(
      `Total recorded audit events for this investigation: ${report.auditSummary.totalEvents}. Most recent operations:`,
    );
    for (const evt of report.auditSummary.recentActions.slice(0, 12)) {
      builder.addBullet(
        `${evt.createdAt}  |  ${evt.actionType} (${evt.targetType}) by ${evt.actorName ?? 'System'}`,
      );
    }
  }

  // 11. Methodology & Limitations
  builder.addSectionHeading(String(sectionNum++), 'Methodology & Analytical Limitations');
  for (const item of report.methodologyAndLimitations) {
    builder.addBullet(item);
  }

  return builder.toPdfBytes(report.reportId);
}
