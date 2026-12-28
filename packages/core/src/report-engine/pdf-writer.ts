import {
  ACTION_LABELS,
  ASSESSMENT_LABELS,
  CONFIDENCE_LABELS,
  DECISION_LABELS,
  ENTITY_LABELS,
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  PRECISION_LABELS,
  PRIORITY_LABELS,
  RELATION_LABELS,
  RELIABILITY_LABELS,
  SEVERITY_LABELS,
  STATEMENT_LABELS,
  STATUS_LABELS,
  THEORY_STATUS_LABELS,
  type InvestigationReportDocument,
  type ReportSectionSelection,
} from '@obscura/shared';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 46;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 52;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

type Rgb = [number, number, number];
const BLUE: Rgb = [0.043, 0.227, 0.396];
const INK: Rgb = [0.06, 0.12, 0.18];
const SOFT: Rgb = [0.27, 0.35, 0.43];
const LINE: Rgb = [0.78, 0.83, 0.88];

type PdfFontKey = 'F1' | 'F2' | 'F3'; // Helvetica, Helvetica-Bold, Courier

/** Characters WinAnsi keeps in 0x80-0x9F, where Unicode has control codes. */
const WIN_ANSI_EXTRAS: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88,
  '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93,
  '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

/**
 * Turns text into the one-byte WinAnsi characters the standard PDF fonts can draw. Anything
 * outside that set becomes "?", so a reader can see that something is missing.
 */
function toWinAnsi(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\u2192/g, '->')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\u0152-\u2122]/g, (c) => {
      const code = WIN_ANSI_EXTRAS[c];
      return code === undefined ? c : String.fromCharCode(code);
    })
    .replace(/[\s\u00a0]+/g, ' ')
    .replace(/[^\x20-\x7e\x80-\xff]+/g, '?')
    .trim();
}

/** True when the text holds a script the standard PDF fonts cannot draw, such as Arabic. */
function hasUndrawableText(input: string): boolean {
  return toWinAnsi(input.replace(/\?/g, '')).includes('?');
}

function escapePdfLiteral(str: string): string {
  return toWinAnsi(str)
    .replace(/[\\()]/g, '\\$&')
    .replace(/[\x80-\xff]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`);
}

function approxCharWidth(font: PdfFontKey, size: number): number {
  if (font === 'F3') return size * 0.6;
  if (font === 'F2') return size * 0.54;
  return size * 0.51;
}

function wrapText(text: string, font: PdfFontKey, size: number, maxWidth: number): string[] {
  const clean = toWinAnsi(text);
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
      this.drawText(this.runningHeaderLeft, MARGIN_X, PAGE_H - 30, 'F1', 8, SOFT);
      this.drawText(
        this.runningHeaderRight,
        PAGE_W - MARGIN_X - this.runningHeaderRight.length * approxCharWidth('F1', 8),
        PAGE_H - 30,
        'F1',
        8,
        SOFT,
      );
      this.drawRule(MARGIN_X, PAGE_H - 36, CONTENT_W, LINE);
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

  addCover(title: string, facts: string): void {
    const titleLines = wrapText(title, 'F2', 18, CONTENT_W - 36);
    const factLines = wrapText(facts, 'F1', 9, CONTENT_W - 36);
    const height = 30 + titleLines.length * 23 + factLines.length * 13;
    const bottom = PAGE_H - MARGIN_TOP - height + 14;
    this.drawRect(MARGIN_X, bottom, CONTENT_W, height, BLUE);
    let y = bottom + height - 30;
    for (const line of titleLines) {
      this.drawText(line, MARGIN_X + 18, y, 'F2', 18, [1, 1, 1]);
      y -= 23;
    }
    for (const line of factLines) {
      this.drawText(line, MARGIN_X + 18, y + 3, 'F1', 9, [0.84, 0.91, 0.97]);
      y -= 13;
    }
    this.cursorY = bottom - 16;
  }

  addCallout(title: string, body: string): void {
    const lines = wrapText(body, 'F1', 9, CONTENT_W - 24);
    const height = 24 + lines.length * 12.5 + 6;
    this.ensureSpace(height + 8);
    const bottom = this.cursorY - height;
    this.drawRect(MARGIN_X, bottom, CONTENT_W, height, [0.99, 0.95, 0.85]);
    this.drawText(title, MARGIN_X + 12, this.cursorY - 16, 'F2', 9.5, INK);
    let y = this.cursorY - 30;
    for (const line of lines) {
      this.drawText(line, MARGIN_X + 12, y, 'F1', 9, INK);
      y -= 12.5;
    }
    this.cursorY = bottom - 12;
  }

  addSectionHeading(title: string): void {
    this.ensureSpace(60);
    this.cursorY -= 12;
    this.drawText(title, MARGIN_X, this.cursorY - 14, 'F2', 14, BLUE);
    this.drawRule(MARGIN_X, this.cursorY - 21, CONTENT_W, BLUE);
    this.cursorY -= 32;
  }

  addSubHeading(text: string): void {
    this.ensureSpace(34);
    this.drawText(text, MARGIN_X, this.cursorY - 10, 'F2', 10, INK);
    this.cursorY -= 17;
  }

  addParagraph(
    text: string,
    options: { font?: PdfFontKey; size?: number; indent?: number; rgb?: Rgb; after?: number } = {},
  ): void {
    const { font = 'F1', size = 9.5, indent = 0, rgb = INK, after = 5 } = options;
    // People write in paragraphs. Keep their line breaks.
    for (const part of text.split(/\r?\n/)) {
      if (!part.trim()) continue;
      for (const line of wrapText(part, font, size, CONTENT_W - indent)) {
        this.ensureSpace(size + 5);
        this.drawText(line, MARGIN_X + indent, this.cursorY - size, font, size, rgb);
        this.cursorY -= size + 3.8;
      }
    }
    this.cursorY -= after;
  }

  addBullet(text: string): void {
    wrapText(text, 'F1', 9.5, CONTENT_W - 12).forEach((line, i) => {
      this.ensureSpace(15);
      if (i === 0) this.drawText('•', MARGIN_X, this.cursorY - 9.5, 'F1', 9.5, SOFT);
      this.drawText(line, MARGIN_X + 12, this.cursorY - 9.5, 'F1', 9.5, INK);
      this.cursorY -= 13.3;
    });
    this.cursorY -= 3;
  }

  addFacts(rows: Array<[string, string]>): void {
    for (const [label, value] of rows) {
      const lines = wrapText(value, 'F1', 9.5, CONTENT_W - 120);
      this.ensureSpace(lines.length * 13.3 + 2);
      this.drawText(label, MARGIN_X, this.cursorY - 9.5, 'F1', 9.5, SOFT);
      for (const line of lines) {
        this.drawText(line, MARGIN_X + 120, this.cursorY - 9.5, 'F1', 9.5, INK);
        this.cursorY -= 13.3;
      }
      this.cursorY -= 1.5;
    }
    this.cursorY -= 6;
  }

  /** One record: its whole title, a line of facts, then whatever else there is to say. */
  addRecord(title: string, facts: string, lines: Array<string | { checksum: string }>): void {
    const titleLines = wrapText(title, 'F2', 10, CONTENT_W);
    this.ensureSpace(titleLines.length * 14 + 34);
    this.cursorY -= 3;
    for (const line of titleLines) {
      this.drawText(line, MARGIN_X, this.cursorY - 10, 'F2', 10, INK);
      this.cursorY -= 14;
    }
    if (facts) this.addParagraph(facts, { size: 8.8, rgb: SOFT, after: 1 });
    for (const line of lines) {
      if (typeof line === 'string') {
        if (line.trim()) this.addParagraph(line, { size: 9.2, after: 1 });
      } else {
        this.addParagraph(line.checksum, { font: 'F3', size: 8, rgb: SOFT, after: 1 });
      }
    }
    this.cursorY -= 5;
    this.drawRule(MARGIN_X, this.cursorY, CONTENT_W, LINE);
    this.cursorY -= 5;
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
      const footerLeft = `Obscura, report ${reportId.slice(0, 8)}`;
      const footerRight = `Page ${idx + 1} of ${totalPages}`;
      pageOps.push(
        `q 0.780 0.830 0.880 RG 0.5 w ${MARGIN_X.toFixed(2)} 38.00 m ${(PAGE_W - MARGIN_X).toFixed(2)} 38.00 l S Q`,
      );
      pageOps.push(
        `BT /F1 8.0 Tf 0.270 0.350 0.430 rg 1 0 0 1 ${MARGIN_X.toFixed(2)} 26.00 Tm (${escapePdfLiteral(footerLeft)}) Tj ET`,
      );
      pageOps.push(
        `BT /F1 8.0 Tf 0.270 0.350 0.430 rg 1 0 0 1 ${(PAGE_W - MARGIN_X - footerRight.length * approxCharWidth('F1', 8)).toFixed(2)} 26.00 Tm (${escapePdfLiteral(footerRight)}) Tj ET`,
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

const joined = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join('. ');
const moment = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const refs = (codes: string[]) =>
  codes.length > 0 ? `Evidence: ${codes.join(', ')}` : 'No evidence linked';
const named = (label: string, items: string[]) =>
  items.length > 0 ? `${label}: ${items.join('; ')}` : '';

/** Lays the report out as an A4 PDF, in the same order and words as on screen. */
export function renderReportToPdf(
  report: InvestigationReportDocument,
  selection: Partial<ReportSectionSelection> = {},
): Uint8Array {
  const opts: ReportSectionSelection = { ...DEFAULT_SECTIONS, ...selection };
  const { summary, sourcedRecords, analyticalFindings, analystInterpretations } = report;
  const shortTitle = summary.title.length > 60 ? `${summary.title.slice(0, 59)}…` : summary.title;
  const pdf = new PdfLayoutBuilder(shortTitle, summary.isDemo ? 'Made-up example' : 'Obscura');

  pdf.addCover(
    summary.title,
    `Case report by ${report.generatedBy.displayName} (${report.generatedBy.email}), ${moment(report.generatedAt)}`,
  );
  if (report.fictionalDemoNotice) pdf.addCallout('Made-up example', report.fictionalDemoNotice);
  if (hasUndrawableText(JSON.stringify(report))) {
    pdf.addCallout(
      'Some text is missing from this PDF',
      'This case contains writing in a script this PDF cannot draw. It appears here as "?". For a complete copy, open the report in Obscura and choose Print.',
    );
  }
  pdf.addParagraph(report.epistemicClassificationNotice, { rgb: SOFT });

  pdf.addSectionHeading('About the case');
  pdf.addParagraph(report.scopeAndObjectives.description);
  pdf.addSubHeading('What it should find out');
  pdf.addParagraph(report.scopeAndObjectives.objectives);
  pdf.addFacts([
    ['Led by', summary.ownerName],
    ['State', `${STATUS_LABELS[summary.status]}, ${PRIORITY_LABELS[summary.priority].toLowerCase()}`],
    ['Kind', formatCategoryLabel(summary.category)],
    ...(summary.tags.length > 0 ? [['Tags', summary.tags.join(', ')] as [string, string]] : []),
    ['Evidence', String(summary.counts.evidence)],
    ['People and things', `${summary.counts.entities}, with ${summary.counts.relationships} connections`],
    ['Events', String(summary.counts.events)],
    [
      'Conflicts',
      `${summary.counts.inconsistencies}, of which ${summary.counts.unresolvedInconsistencies} not settled`,
    ],
    ['Theories', String(summary.counts.hypotheses)],
  ]);

  if (opts.includeEvidenceInventory) {
    pdf.addSectionHeading('Evidence');
    if (sourcedRecords.evidenceInventory.length === 0) pdf.addParagraph('None.');
    for (const ev of sourcedRecords.evidenceInventory) {
      pdf.addRecord(
        `[${ev.refCode}] ${ev.title}`,
        joined([
          formatCategoryLabel(ev.evidenceType),
          ev.source && `Source: ${ev.source}`,
          ev.originalFilename ? `File: ${ev.originalFilename}` : 'No file',
        ]),
        [
          ev.description,
          ev.extractedExcerpt ? `From the text: ${ev.extractedExcerpt}` : '',
          ...(ev.sha256Hash ? [{ checksum: `SHA-256 ${ev.sha256Hash}` }] : []),
        ],
      );
    }
  }

  if (opts.includeEntities) {
    pdf.addSectionHeading('People and things');
    if (sourcedRecords.entities.length === 0) pdf.addParagraph('None.');
    for (const ent of sourcedRecords.entities) {
      pdf.addRecord(
        ent.name,
        joined([
          ENTITY_LABELS[ent.entityType],
          ent.aliases.length > 0 && `Also called ${ent.aliases.join(', ')}`,
          `${ent.degreeCentrality} connections`,
          refs(ent.supportingEvidenceRefs),
        ]),
        [
          ent.description,
          Object.entries(ent.attributes)
            .map(([key, value]) => `${formatCategoryLabel(key)}: ${String(value)}`)
            .join('; '),
          `How sure: ${CONFIDENCE_LABELS[ent.confidence].toLowerCase()}. Source: ${RELIABILITY_LABELS[ent.sourceReliability].toLowerCase()}.`,
        ],
      );
    }
  }

  if (opts.includeRelationships) {
    pdf.addSectionHeading('Connections');
    if (sourcedRecords.relationships.length === 0) pdf.addParagraph('None.');
    else pdf.addParagraph(analyticalFindings.graphSummary.epistemicNote, { rgb: SOFT });
    for (const rel of sourcedRecords.relationships) {
      pdf.addRecord(
        `${rel.sourceEntityName} ${RELATION_LABELS[rel.relationshipType]} ${rel.targetEntityName}`,
        joined([
          ASSESSMENT_LABELS[rel.assessmentStatus],
          `How sure: ${CONFIDENCE_LABELS[rel.confidence].toLowerCase()}`,
          refs(rel.supportingEvidenceRefs),
        ]),
        [rel.description],
      );
    }
  }

  if (opts.includeTimeline) {
    const { events, anomalySummaries, gapSummaries } = sourcedRecords.timeline;
    pdf.addSectionHeading('Timeline');
    if (events.length === 0) pdf.addParagraph('None.');
    if (anomalySummaries.length + gapSummaries.length > 0) {
      pdf.addSubHeading('To check');
      for (const text of [...anomalySummaries, ...gapSummaries]) pdf.addBullet(text);
    }
    for (const ev of events) {
      pdf.addRecord(
        `${ev.displayTimestamp}: ${ev.title}`,
        joined([
          formatCategoryLabel(ev.category),
          ev.location,
          `Exact: ${PRECISION_LABELS[ev.timestampPrecision].toLowerCase()}`,
          ev.orderingStatus === 'estimated' && 'Order not certain',
          refs(ev.supportingEvidenceRefs),
        ]),
        [ev.description, named('Involved', ev.associatedEntityNames)],
      );
    }
  }

  if (opts.includeInconsistencies) {
    pdf.addSectionHeading('Conflicts');
    if (analyticalFindings.inconsistencies.length === 0) pdf.addParagraph('None found.');
    for (const inc of analyticalFindings.inconsistencies) {
      pdf.addRecord(
        inc.summary,
        joined([
          SEVERITY_LABELS[inc.severity],
          DECISION_LABELS[inc.status],
          refs(inc.supportingEvidenceRefs),
        ]),
        [
          inc.explanation,
          ...inc.differingFields.map(
            (d) =>
              `${formatCategoryLabel(d.field)}: "${d.valueA}" (${d.recordALabel}), "${d.valueB}" (${d.recordBLabel})`,
          ),
          inc.falsePositiveConsiderations
            ? `It may be harmless. ${inc.falsePositiveConsiderations}`
            : '',
          inc.reviewNotes ? `Decision by ${inc.reviewedByName ?? 'someone'}: ${inc.reviewNotes}` : '',
        ],
      );
    }
  }

  if (opts.includeHypotheses) {
    pdf.addSectionHeading('Theories');
    if (analystInterpretations.hypotheses.length === 0) pdf.addParagraph('None.');
    else {
      pdf.addParagraph(analystInterpretations.competingMatrixSummary.epistemicNotice, { rgb: SOFT });
    }
    const listed = (items: Array<{ refCode: string; title: string; notes: string }>) =>
      items.map((e) => `[${e.refCode}] ${e.title}${e.notes ? ` (${e.notes})` : ''}`);
    for (const hyp of analystInterpretations.hypotheses) {
      pdf.addRecord(
        hyp.title,
        joined([
          THEORY_STATUS_LABELS[hyp.status],
          hyp.balanceLabel,
          `Marked as: ${STATEMENT_LABELS[hyp.epistemicCategory].toLowerCase()}`,
        ]),
        [
          hyp.description,
          named('For', listed(hyp.supportingEvidence)),
          named('Against', listed(hyp.contradictingEvidence)),
          named('Background', listed(hyp.contextualEvidence)),
          named('It takes for granted', hyp.assumptions),
          named('Still open', hyp.unresolvedQuestions),
          hyp.investigatorAssessment ? `View: ${hyp.investigatorAssessment}` : '',
        ],
      );
    }
  }

  if (opts.includeAnalystNotes) {
    pdf.addSectionHeading('Notes');
    let any = false;
    for (const label of EPISTEMIC_LABELS) {
      for (const note of analystInterpretations.notesByEpistemicLabel[label] ?? []) {
        any = true;
        pdf.addRecord(
          note.title,
          joined([STATEMENT_LABELS[label], `${note.authorName}, ${moment(note.updatedAt)}`]),
          [note.content],
        );
      }
    }
    if (!any) pdf.addParagraph('None.');
  }

  pdf.addSectionHeading('Still open');
  if (report.unresolvedQuestions.length === 0) pdf.addParagraph('Nothing.');
  for (const q of report.unresolvedQuestions) pdf.addBullet(`${q.sourceTitle}: ${q.question}`);

  if (opts.includeAuditSummary) {
    pdf.addSectionHeading('Activity');
    const recent = report.auditSummary.recentActions;
    pdf.addParagraph(
      `The last ${recent.length} of ${report.auditSummary.totalEvents} recorded actions in this case.`,
      { rgb: SOFT },
    );
    for (const evt of recent) {
      pdf.addBullet(
        `${moment(evt.createdAt)}: ${ACTION_LABELS[evt.actionType]}, by ${evt.actorName ?? 'Obscura'}`,
      );
    }
  }

  pdf.addSectionHeading('How to read this report');
  for (const item of report.methodologyAndLimitations) pdf.addBullet(item);

  return pdf.toPdfBytes(report.reportId);
}
