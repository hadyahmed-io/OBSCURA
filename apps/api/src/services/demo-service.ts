import crypto from 'node:crypto';
import { buildHypothesisRevisionEntry } from '@obscura/core';
import {
  analysisRules,
  and,
  entities,
  eq,
  events,
  evidence,
  evidenceEntities,
  evidenceEvents,
  evidenceTags,
  evidenceVersions,
  extractedContents,
  hypotheses,
  hypothesisEvidence,
  inconsistencies,
  investigationNotes,
  investigations,
  investigationTags,
  relationships,
  tags,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  deterministicTagColor,
  normalizeTagName,
  type DemoSeedResult,
  type EntityType,
  type EpistemicLabel,
  type EventCategory,
  type EvidenceType,
  type HypothesisEvidenceStance,
  type HypothesisStatus,
  type RelationshipType,
  type TimestampPrecision,
} from '@obscura/shared';
import type { LocalEvidenceStorage } from '@obscura/storage';
import type { AnalysisService } from './analysis-service.js';
import type { AuditService } from './audit-service.js';

export const DEMO_INVESTIGATION_TITLE =
  'Operation Glass Harbor — MV Albatross Cold-Chain Diversion (Fictional Demo)';

function deterministicSha256(seedText: string): string {
  return crypto.createHash('sha256').update(seedText).digest('hex');
}

interface DemoEntitySeed {
  key: string;
  entityType: EntityType;
  name: string;
  aliases: string[];
  description: string;
  attributes: Record<string, unknown>;
  graphX: number;
  graphY: number;
  confidence: 'low' | 'medium' | 'high';
  sourceReliability: 'doubtful' | 'fairly_reliable' | 'usually_reliable' | 'reliable';
}

interface DemoEvidenceSeed {
  key: string;
  evidenceType: EvidenceType;
  title: string;
  source: string;
  originalFilename: string | null;
  description: string;
  extractedText: string;
  tags: string[];
  sharedHashGroup?: string;
  entityKeys: string[];
}

interface DemoEventSeed {
  key: string;
  title: string;
  category: EventCategory;
  startTimestamp: string | null;
  endTimestamp: string | null;
  rawDateText: string | null;
  timezone: string;
  timestampPrecision: TimestampPrecision;
  location: string | null;
  description: string;
  entityKeys: string[];
  evidenceKeys: string[];
}

export class DemoService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
    private readonly analysisService: AnalysisService,
    private readonly storage: LocalEvidenceStorage,
  ) {}

  async seedDemo(userId: string): Promise<DemoSeedResult> {
    const existing = await this.findExistingDemo(userId);
    if (existing) {
      return existing;
    }
    return this.createFreshDemo(userId, 'demo.seeded');
  }

  async resetDemo(userId: string): Promise<DemoSeedResult> {
    const db = this.database.db;
    // Strictly delete ONLY demo investigations (`isDemo = true`) belonging to this user.
    // Delete hypotheses first so `hypothesis_evidence.evidence_id ON DELETE RESTRICT` never blocks cascade.
    const removed = await db.transaction(async (tx) => {
      const existingDemos = await tx
        .select({ id: investigations.id })
        .from(investigations)
        .where(and(eq(investigations.ownerId, userId), eq(investigations.isDemo, true)));

      for (const demo of existingDemos) {
        await tx.delete(hypotheses).where(eq(hypotheses.investigationId, demo.id));
        await tx.delete(investigations).where(eq(investigations.id, demo.id));
      }
      return existingDemos;
    });
    for (const demo of removed) {
      await this.storage.deleteInvestigationBlobs(demo.id);
    }

    return this.createFreshDemo(userId, 'demo.reset');
  }

  private async findExistingDemo(userId: string): Promise<DemoSeedResult | null> {
    const db = this.database.db;
    const [row] = await db
      .select({ id: investigations.id, title: investigations.title })
      .from(investigations)
      .where(and(eq(investigations.ownerId, userId), eq(investigations.isDemo, true)))
      .limit(1);

    if (!row) return null;

    const [ev, ent, rel, evt, hyp, inc, notes] = await Promise.all([
      db.select({ id: evidence.id }).from(evidence).where(eq(evidence.investigationId, row.id)),
      db.select({ id: entities.id }).from(entities).where(eq(entities.investigationId, row.id)),
      db
        .select({ id: relationships.id })
        .from(relationships)
        .where(eq(relationships.investigationId, row.id)),
      db.select({ id: events.id }).from(events).where(eq(events.investigationId, row.id)),
      db.select({ id: hypotheses.id }).from(hypotheses).where(eq(hypotheses.investigationId, row.id)),
      db
        .select({ id: inconsistencies.id })
        .from(inconsistencies)
        .where(eq(inconsistencies.investigationId, row.id)),
      db
        .select({ id: investigationNotes.id })
        .from(investigationNotes)
        .where(eq(investigationNotes.investigationId, row.id)),
    ]);

    return {
      investigationId: row.id,
      title: row.title,
      alreadyExisted: true,
      counts: {
        evidence: ev.length,
        entities: ent.length,
        relationships: rel.length,
        events: evt.length,
        hypotheses: hyp.length,
        inconsistencies: inc.length,
        notes: notes.length,
      },
    };
  }

  private async createFreshDemo(
    userId: string,
    auditAction: 'demo.seeded' | 'demo.reset',
  ): Promise<DemoSeedResult> {
    const db = this.database.db;
    const [user] = await db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const actorName = user?.displayName ?? 'Investigator';

    // 14 Fictional Interconnected Entities
    const entitySeeds: DemoEntitySeed[] = [
      {
        key: 'henrik',
        entityType: 'person',
        name: 'Henrik Lindholm',
        aliases: ['H. Lindholm', 'Director Lindholm'],
        description:
          '[Fictional] Logistics Director at Valen Maritime Holdings listed on Berth 7 customs authorization.',
        attributes: { role: 'Logistics Director', passport: 'NO-448219', nationality: 'Norwegian' },
        graphX: 0,
        graphY: -120,
        confidence: 'high',
        sourceReliability: 'usually_reliable',
      },
      {
        key: 'henrik_dup',
        entityType: 'person',
        name: 'Henrik Lindholme',
        aliases: ['H. Lindholm'],
        description:
          '[Fictional] Alternate spelling appearing on Sable Freeport clearance filing with differing passport number.',
        attributes: { role: 'Operations Signatory', passport: 'MT-993014', nationality: 'Maltese' },
        graphX: 165,
        graphY: -195,
        confidence: 'low',
        sourceReliability: 'doubtful',
      },
      {
        key: 'nadia',
        entityType: 'person',
        name: 'Nadia Okafor',
        aliases: ['Inspector Okafor'],
        description: '[Fictional] Senior Customs Inspector assigned to Port of Corvina Berth 7.',
        attributes: { role: 'Customs Inspector', badge: 'CRV-209' },
        graphX: -220,
        graphY: -60,
        confidence: 'high',
        sourceReliability: 'reliable',
      },
      {
        key: 'tomasz',
        entityType: 'person',
        name: 'Tomasz Kowalski',
        aliases: ['Chief Eng. Kowalski'],
        description: '[Fictional] Chief Engineer aboard MV Albatross who logged the AIS power loss.',
        attributes: { role: 'Chief Engineer', vessel: 'MV Albatross' },
        graphX: 195,
        graphY: 40,
        confidence: 'high',
        sourceReliability: 'usually_reliable',
      },
      {
        key: 'claire',
        entityType: 'person',
        name: 'Claire Beaumont',
        aliases: ['C. Beaumont'],
        description: '[Fictional] Nominee signatory for Orchid Bay Trust in Geneva.',
        attributes: { role: 'Authorized Signatory', jurisdiction: 'Geneva' },
        graphX: -200,
        graphY: 165,
        confidence: 'medium',
        sourceReliability: 'fairly_reliable',
      },
      {
        key: 'valen',
        entityType: 'organization',
        name: 'Valen Maritime Holdings',
        aliases: ['Valen Shipping'],
        description: '[Fictional] Registered commercial operator of MV Albatross.',
        attributes: { registry: 'Oslo Maritime Registry', fleet_size: '14' },
        graphX: -20,
        graphY: 20,
        confidence: 'high',
        sourceReliability: 'reliable',
      },
      {
        key: 'kestrel',
        entityType: 'organization',
        name: 'Kestrel Cold-Chain Logistics',
        aliases: ['Kestrel Pharma Cargo'],
        description:
          '[Fictional] Pharmaceutical shipper reporting 12 missing temperature-controlled containers.',
        attributes: { sector: 'Biotech Logistics', claim_id: 'KCL-2026-884' },
        graphX: -260,
        graphY: 50,
        confidence: 'high',
        sourceReliability: 'reliable',
      },
      {
        key: 'orchid',
        entityType: 'organization',
        name: 'Orchid Bay Trust',
        aliases: ['OBT Clearing'],
        description: '[Fictional] Offshore escrow entity receiving urgent charter settlement wire.',
        attributes: { jurisdiction: 'Geneva / St. Helier' },
        graphX: -40,
        graphY: 195,
        confidence: 'medium',
        sourceReliability: 'fairly_reliable',
      },
      {
        key: 'corvina',
        entityType: 'location',
        name: 'Port of Corvina — Berth 7',
        aliases: ['Corvina Berth 7'],
        description: '[Fictional] Deep-water container pier where MV Albatross docked overnight.',
        attributes: { country: 'Fictional Atlantic Port', timezone: 'Europe/Lisbon' },
        graphX: 170,
        graphY: 165,
        confidence: 'high',
        sourceReliability: 'reliable',
      },
      {
        key: 'sable',
        entityType: 'location',
        name: 'Sable Freeport Customs Annex',
        aliases: ['Sable Freeport'],
        description: '[Fictional] Secondary transit zone listed on amended bill of lading.',
        attributes: { country: 'Fictional Freeport', timezone: 'UTC' },
        graphX: 330,
        graphY: 120,
        confidence: 'medium',
        sourceReliability: 'fairly_reliable',
      },
      {
        key: 'geneva',
        entityType: 'location',
        name: 'Geneva Clearing Office',
        aliases: ['Rue du Rhone Office'],
        description: '[Fictional] Financial office where Henrik Lindholm was logged signing escrow release.',
        attributes: { city: 'Geneva', timezone: 'Europe/Zurich' },
        graphX: -170,
        graphY: -185,
        confidence: 'high',
        sourceReliability: 'usually_reliable',
      },
      {
        key: 'albatross',
        entityType: 'vehicle',
        name: 'MV Albatross',
        aliases: ['Albatross Carrier', 'IMO 9841205'],
        description: '[Fictional] Refrigerated container vessel carrying Kestrel cold-chain consignment.',
        attributes: { imo: '9841205', flag: 'Norway', capacity_teu: '1850' },
        graphX: 110,
        graphY: -45,
        confidence: 'high',
        sourceReliability: 'reliable',
      },
      {
        key: 'transponder',
        entityType: 'device',
        name: 'AIS Transponder Unit TX-44',
        aliases: ['Unit TX-44'],
        description: '[Fictional] Primary marine AIS beacon aboard MV Albatross exhibiting 3h40m signal gap.',
        attributes: { serial: 'TX44-9012', firmware: 'v4.2.1' },
        graphX: 295,
        graphY: -45,
        confidence: 'high',
        sourceReliability: 'usually_reliable',
      },
      {
        key: 'account',
        entityType: 'account',
        name: 'Account CH93-0041-VALEN',
        aliases: ['Valen Escrow Account'],
        description: '[Fictional] Corporate settlement account used for midnight wire to Orchid Bay Trust.',
        attributes: { iban: 'CH93-0041-0000-VALEN', currency: 'EUR' },
        graphX: -120,
        graphY: 110,
        confidence: 'medium',
        sourceReliability: 'usually_reliable',
      },
    ];

    // 22 Fictional Evidence Records (exceeding >= 20 requirement)
    const evidenceSeeds: DemoEvidenceSeed[] = [
      {
        key: 'ev01',
        evidenceType: 'dataset',
        title: 'Corvina Berth 7 Manifest Export (Port Authority)',
        source: 'Port of Corvina Customs Registry',
        originalFilename: 'corvina-berth7-manifest.csv',
        description: '[Fictional] Official port CSV listing 12 Kestrel cold-chain containers unloaded sealed at Berth 7.',
        extractedText:
          'FICTIONAL DEMO DATA: Vessel MV Albatross IMO 9841205 docked Port of Corvina Berth 7. Batch KCL-4401 through KCL-4412 logged sealed at 02:15 WET. Consignee Valen Maritime Holdings.',
        tags: ['manifest', 'berth-7', 'fictional-demo'],
        sharedHashGroup: 'duplicate_manifest_group',
        entityKeys: ['albatross', 'corvina', 'valen', 'kestrel'],
      },
      {
        key: 'ev02',
        evidenceType: 'document',
        title: 'Leaked Manifest Spreadsheet Copy (Broker Tip)',
        source: 'Anonymous Maritime Broker Submission',
        originalFilename: 'broker-copy-manifest.csv',
        description: '[Fictional] Byte-identical copy of port manifest submitted under a different claimed broker source.',
        extractedText:
          'FICTIONAL DEMO DATA: Vessel MV Albatross IMO 9841205 docked Port of Corvina Berth 7. Batch KCL-4401 through KCL-4412 logged sealed at 02:15 WET. Consignee Valen Maritime Holdings.',
        tags: ['manifest', 'duplicate-check', 'fictional-demo'],
        sharedHashGroup: 'duplicate_manifest_group',
        entityKeys: ['albatross', 'corvina'],
      },
      {
        key: 'ev03',
        evidenceType: 'dataset',
        title: 'AIS Telemetry Feed — Unit TX-44 (Nov 10–14)',
        source: 'Regional Maritime Satellite Feed',
        originalFilename: 'ais-tx44-telemetry.csv',
        description: '[Fictional] Satellite AIS track showing clean transmissions followed by a 3h40m blackout 14nm off Corvina.',
        extractedText:
          'FICTIONAL DEMO DATA: Transponder Unit TX-44 on MV Albatross lost signal 2026-11-12T22:10:00Z, reappeared 2026-11-13T01:50:00Z inside Corvina harbor channel.',
        tags: ['ais', 'telemetry', 'fictional-demo'],
        entityKeys: ['albatross', 'transponder', 'corvina'],
      },
      {
        key: 'ev04',
        evidenceType: 'text',
        title: 'Chief Engineer Bridge Power-Log Entry',
        source: 'MV Albatross Engine Room Logbook',
        originalFilename: 'bridge-power-log.txt',
        description: '[Fictional] Signed log from Tomasz Kowalski noting an unexpected breaker trip on AIS bus TX-44.',
        extractedText:
          'FICTIONAL DEMO DATA: 22:08 UTC main breaker B-14 tripped. Chief Engineer Tomasz Kowalski inspected cabinet; breaker switch showed manual toggle position rather than thermal fault.',
        tags: ['engineering', 'ais', 'fictional-demo'],
        entityKeys: ['tomasz', 'transponder', 'albatross'],
      },
      {
        key: 'ev05',
        evidenceType: 'document',
        title: 'Berth 7 Physical Inspection Sheet — Inspector Okafor',
        source: 'Corvina Customs Inspection Unit',
        originalFilename: 'berth7-inspection-okafor.pdf',
        description: '[Fictional] Inspection record stating 4 of 12 containers on MV Albatross arrived unsealed with missing thermal seals.',
        extractedText:
          'FICTIONAL DEMO DATA: Inspector Nadia Okafor inspected MV Albatross consignment at Berth 7. Containers KCL-4409 to KCL-4412 observed unsealed and emptied prior to morning customs tally.',
        tags: ['customs', 'seal-breach', 'fictional-demo'],
        entityKeys: ['nadia', 'albatross', 'corvina', 'kestrel'],
      },
      {
        key: 'ev06',
        evidenceType: 'email',
        title: 'Email: Emergency Reefer Reroute Notice (Valen -> Kestrel)',
        source: 'Kestrel Compliance Mail Archive',
        originalFilename: 'reroute-notice-nov13.eml',
        description: '[Fictional] Email sent 06:40 UTC claiming power failure forced temporary cold-storage transfer to Sable Freeport.',
        extractedText:
          'FICTIONAL DEMO DATA: From henrik@valen-fictional.example To ops@kestrel-fictional.example. Subject: Urgent Cold-Chain Reroute. MV Albatross compressor fault necessitated transfer to Sable Freeport annex.',
        tags: ['email', 'cold-chain', 'fictional-demo'],
        entityKeys: ['henrik', 'valen', 'kestrel', 'sable'],
      },
      {
        key: 'ev07',
        evidenceType: 'document',
        title: 'Geneva Clearing Office Visitor Sign-In Ledger',
        source: 'Geneva Office Building Security',
        originalFilename: 'geneva-visitor-log.pdf',
        description: '[Fictional] Physical lobby register placing Henrik Lindholm in Geneva between 09:00 and 11:30 CET on Nov 13.',
        extractedText:
          'FICTIONAL DEMO DATA: 2026-11-13 09:00 CET Sign-in Henrik Lindholm (Passport NO-448219) visiting Orchid Bay Trust / Claire Beaumont, Suite 410 Geneva Clearing Office.',
        tags: ['alibi', 'geneva', 'fictional-demo'],
        entityKeys: ['henrik', 'claire', 'orchid', 'geneva'],
      },
      {
        key: 'ev08',
        evidenceType: 'image',
        title: 'Pier Gate Badge Scan Snapshot — Berth 7 South',
        source: 'Corvina Port Physical Security',
        originalFilename: 'gate7-badge-scan.png',
        description: '[Fictional] Badge access record logging credential assigned to Henrik Lindholm at Corvina Berth 7 at 08:30 WET (08:30 UTC).',
        extractedText:
          'FICTIONAL DEMO DATA: Gate 7 South Entry 2026-11-13 08:30 WET Badge #VLN-044 (Henrik Lindholm). Exit logged 10:45 WET.',
        tags: ['access-control', 'berth-7', 'fictional-demo'],
        entityKeys: ['henrik', 'corvina'],
      },
      {
        key: 'ev09',
        evidenceType: 'dataset',
        title: 'SWIFT Wire Confirmation — EUR 1.42M to Orchid Bay Trust',
        source: 'Financial Intelligence Request (Fictional)',
        originalFilename: 'swift-ch93-valen-orchid.json',
        description: '[Fictional] Wire ledger showing EUR 1,420,000 moved from Account CH93-0041-VALEN to Orchid Bay Trust on Nov 13.',
        extractedText:
          'FICTIONAL DEMO DATA: Transfer REF-88291 EUR 1,420,000 from Account CH93-0041-VALEN (Valen Maritime Holdings) to Orchid Bay Trust, beneficiary signatory Claire Beaumont, memo "Emergency Charter Storage".',
        tags: ['financial', 'wire', 'fictional-demo'],
        entityKeys: ['account', 'valen', 'orchid', 'claire'],
      },
      {
        key: 'ev10',
        evidenceType: 'document',
        title: 'Sable Freeport Amended Bill of Lading (Draft #2)',
        source: 'Sable Freeport Brokerage Desk',
        originalFilename: 'sable-amended-bol.pdf',
        description: '[Fictional] Amended customs filing signed by "Henrik Lindholme" with Maltese passport MT-993014.',
        extractedText:
          'FICTIONAL DEMO DATA: Amended Bill of Lading #SF-2026-908 submitted by Henrik Lindholme (Passport MT-993014) declaring MV Albatross arrival Nov 15 with 12 cold-chain units.',
        tags: ['customs', 'identity-check', 'fictional-demo'],
        entityKeys: ['henrik_dup', 'sable', 'albatross'],
      },
      {
        key: 'ev11',
        evidenceType: 'message',
        title: 'Encrypted Chat Excerpt — Crane Dispatch Channel',
        source: 'Corvina Terminal Forensics Export',
        originalFilename: 'crane-dispatch-chat.txt',
        description: '[Fictional] Night-shift dispatch messages ordering Crane 3 to work Berth 7 with floodlights dimmed.',
        extractedText:
          'FICTIONAL DEMO DATA: 02:35 WET Dispatcher: "Move 4 white reefer boxes off Albatross deck straight to unmarked flatbed, skip scale house."',
        tags: ['messages', 'berth-7', 'fictional-demo'],
        entityKeys: ['albatross', 'corvina'],
      },
      {
        key: 'ev12',
        evidenceType: 'text',
        title: 'Witness Statement — Night Tugboat Pilot',
        source: 'Harbor Master Interview Notes',
        originalFilename: 'tug-pilot-statement.txt',
        description: '[Fictional] Tug pilot states MV Albatross moored at Berth 7 around 02:00 WET with running lights on.',
        extractedText:
          'FICTIONAL DEMO DATA: Pilot observed MV Albatross approaching Berth 7 at 01:55 WET on Nov 13; vessel transponder did not show on bridge radar until inside breakwater.',
        tags: ['witness', 'berth-7', 'fictional-demo'],
        entityKeys: ['albatross', 'corvina', 'transponder'],
      },
      {
        key: 'ev13',
        evidenceType: 'dataset',
        title: 'Cold-Chain IoT Temperature Sensor Log (KCL-4401–4412)',
        source: 'Kestrel Telemetry Cloud Export',
        originalFilename: 'kestrel-iot-temps.csv',
        description: '[Fictional] Continuous -20C sensor readings showing zero compressor fault aboard MV Albatross.',
        extractedText:
          'FICTIONAL DEMO DATA: Units KCL-4401 to KCL-4408 held -20.1C continuously. Units KCL-4409 to KCL-4412 showed door-open ambient spike +11C at 03:05 UTC inside Corvina port coordinates.',
        tags: ['iot', 'cold-chain', 'fictional-demo'],
        entityKeys: ['kestrel', 'albatross', 'corvina'],
      },
      {
        key: 'ev14',
        evidenceType: 'audio',
        title: 'VHF Channel 16 Harbor Control Recording Transcript',
        source: 'Corvina Coast Guard Archive',
        originalFilename: 'vhf-ch16-nov13-transcript.txt',
        description: '[Fictional] Radio transcript of MV Albatross requesting delayed berth entry citing minor electrical fault.',
        extractedText:
          'FICTIONAL DEMO DATA: 01:42 UTC MV Albatross: "Corvina Control, minor auxiliary panel reset complete, proceeding to Berth 7 as scheduled." No refrigeration failure reported.',
        tags: ['audio', 'vhf', 'fictional-demo'],
        entityKeys: ['albatross', 'corvina'],
      },
      {
        key: 'ev15',
        evidenceType: 'web_reference',
        title: 'Corporate Registry Filing — Orchid Bay Trust',
        source: 'Public Commercial Registry Snapshot',
        originalFilename: null,
        description: '[Fictional] Registry extract listing Claire Beaumont as nominee director formed 9 days before shipment.',
        extractedText:
          'FICTIONAL DEMO DATA: Orchid Bay Trust incorporated 2026-11-04. Nominee Director: Claire Beaumont. Registered address matches Geneva Clearing Office.',
        tags: ['osint', 'corporate-registry', 'fictional-demo'],
        entityKeys: ['orchid', 'claire', 'geneva'],
      },
      {
        key: 'ev16',
        evidenceType: 'email',
        title: 'Email: Kestrel Insurance Claim Filing',
        source: 'Kestrel Legal Department',
        originalFilename: 'kestrel-insurance-claim.eml',
        description: '[Fictional] Formal loss notice valuing missing 4 pharmaceutical containers at EUR 4.8M.',
        extractedText:
          'FICTIONAL DEMO DATA: Kestrel Cold-Chain Logistics claims loss of containers KCL-4409 through KCL-4412 valued at EUR 4,800,000 following unverified unloading at Corvina.',
        tags: ['insurance', 'financial', 'fictional-demo'],
        entityKeys: ['kestrel', 'valen'],
      },
      {
        key: 'ev17',
        evidenceType: 'document',
        title: 'Sable Freeport Warehouse Inventory Certificate (Zero Cold-Chain Receipt)',
        source: 'Sable Freeport Port Authority',
        originalFilename: 'sable-negative-receipt.pdf',
        description: '[Fictional] Official customs attestation confirming NO Kestrel pharmaceutical containers arrived at Sable Freeport.',
        extractedText:
          'FICTIONAL DEMO DATA: Sable Freeport Annex confirms zero containers matching prefix KCL-44xx entered cold-storage inventory between Nov 12 and Nov 20, 2026.',
        tags: ['customs', 'sable-freeport', 'fictional-demo'],
        entityKeys: ['sable', 'kestrel'],
      },
      {
        key: 'ev18',
        evidenceType: 'manual_record',
        title: 'Investigator Call Note — Corvina Crane Maintenance Lead',
        source: 'Telephone Interview (Fictional)',
        originalFilename: null,
        description: '[Fictional] Maintenance lead confirmed Crane 3 operated 02:20–03:30 WET without a scheduled work order.',
        extractedText:
          'FICTIONAL DEMO DATA: Crane 3 telemetry shows 4 container lifts off MV Albatross between 02:25 and 03:20 WET onto unlogged road trailers.',
        tags: ['interview', 'berth-7', 'fictional-demo'],
        entityKeys: ['corvina', 'albatross'],
      },
      {
        key: 'ev19',
        evidenceType: 'document',
        title: 'Airline Passenger Verification — Lisbon to Geneva Flight LX-2081',
        source: 'Carrier Confirmation Record (Fictional)',
        originalFilename: 'flight-lx2081-verification.pdf',
        description: '[Fictional] Airline record showing Henrik Lindholm boarded evening flight Nov 12 arriving Geneva 22:40 CET.',
        extractedText:
          'FICTIONAL DEMO DATA: Passenger Henrik Lindholm (Passport NO-448219) checked in and boarded LX-2081 departing Nov 12 19:15 WET, landed Geneva 22:40 CET.',
        tags: ['travel', 'alibi', 'fictional-demo'],
        entityKeys: ['henrik', 'geneva'],
      },
      {
        key: 'ev20',
        evidenceType: 'image',
        title: 'Port Security Still — Unidentified Badge Holder at Gate 7',
        source: 'Corvina CCTV Still Export',
        originalFilename: 'gate7-cctv-still.jpg',
        description: '[Fictional] Grainy gate camera still showing badge #VLN-044 swiped by an individual wearing high-vis jacket and cap.',
        extractedText:
          'FICTIONAL DEMO DATA: Gate 7 CCTV 08:30 WET shows badge #VLN-044 tapped by hooded individual whose facial profile does not match passport photo of Henrik Lindholm.',
        tags: ['cctv', 'access-control', 'fictional-demo'],
        entityKeys: ['corvina', 'henrik'],
      },
      {
        key: 'ev21',
        evidenceType: 'text',
        title: 'Undated Shell Company Incorporation Memo',
        source: 'Recovered Draft Folder (Fictional)',
        originalFilename: 'orchid-draft-memo.txt',
        description: '[Fictional] Unanchored draft memorandum discussing escrow fee split without a verified date.',
        extractedText:
          'FICTIONAL DEMO DATA: Draft memo regarding Orchid Bay Trust escrow retention and secondary charter billing structure. Date field left blank.',
        tags: ['draft', 'financial', 'fictional-demo'],
        entityKeys: ['orchid', 'claire', 'valen'],
      },
      {
        key: 'ev22',
        evidenceType: 'dataset',
        title: 'Kestrel Warehouse Pre-Shipment Loading Weighbridge Log',
        source: 'Kestrel Origin Depot',
        originalFilename: 'kestrel-weighbridge-nov09.csv',
        description: '[Fictional] Certified weighbridge export proving all 12 containers were physically packed, weighed, and sealed prior to loading onto MV Albatross.',
        extractedText:
          'FICTIONAL DEMO DATA: Nov 9 origin weighbridge verifies gross weights (18.4t–19.1t each) and intact tamper seals on KCL-4401 through KCL-4412 loaded onto MV Albatross.',
        tags: ['weighbridge', 'origin', 'fictional-demo'],
        entityKeys: ['kestrel', 'albatross'],
      },
    ];

    // 16 Fictional Timeline Events (exceeding >= 15 requirement)
    const eventSeeds: DemoEventSeed[] = [
      {
        key: 't01',
        title: 'Orchid Bay Trust Incorporation',
        category: 'document_event',
        startTimestamp: '2026-11-04T09:00:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'Europe/Zurich',
        timestampPrecision: 'day',
        location: 'Geneva Clearing Office',
        description: '[Fictional] Offshore escrow entity registered with Claire Beaumont as nominee director.',
        entityKeys: ['orchid', 'claire', 'geneva'],
        evidenceKeys: ['ev15'],
      },
      {
        key: 't02',
        title: 'Origin Weighbridge Loading — 12 Cold-Chain Containers',
        category: 'movement',
        startTimestamp: '2026-11-09T10:00:00.000Z',
        endTimestamp: '2026-11-09T14:30:00.000Z',
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'exact',
        location: 'Kestrel Origin Port',
        description: '[Fictional] All 12 KCL-44xx refrigerated containers weighed, sealed, and loaded onto MV Albatross.',
        entityKeys: ['kestrel', 'albatross'],
        evidenceKeys: ['ev22'],
      },
      {
        key: 't03',
        title: 'MV Albatross Departure for Port of Corvina',
        category: 'movement',
        startTimestamp: '2026-11-09T17:00:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'hour',
        location: 'North Atlantic Corridor',
        description: '[Fictional] Vessel departs with continuous AIS TX-44 signal and steady -20C reefer telemetry.',
        entityKeys: ['albatross', 'transponder', 'tomasz'],
        evidenceKeys: ['ev03', 'ev13'],
      },
      {
        key: 't04',
        title: 'Henrik Lindholm Boards Flight LX-2081 to Geneva',
        category: 'movement',
        startTimestamp: '2026-11-12T19:15:00.000Z',
        endTimestamp: '2026-11-12T21:40:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'exact',
        location: 'Lisbon -> Geneva',
        description: '[Fictional] Airline confirmation places Henrik Lindholm landing in Geneva 22:40 CET on Nov 12.',
        entityKeys: ['henrik', 'geneva'],
        evidenceKeys: ['ev19'],
      },
      {
        key: 't05',
        title: 'AIS Transponder Unit TX-44 Signal Blackout',
        category: 'system_log',
        startTimestamp: '2026-11-12T22:10:00.000Z',
        endTimestamp: '2026-11-13T01:50:00.000Z',
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'exact',
        location: '14nm West of Corvina',
        description: '[Fictional] 3h40m AIS telemetry loss; Chief Engineer noted manual toggle position on breaker B-14.',
        entityKeys: ['albatross', 'transponder', 'tomasz'],
        evidenceKeys: ['ev03', 'ev04'],
      },
      {
        key: 't06',
        title: 'VHF Channel 16 Harbor Control Approach Call',
        category: 'communication',
        startTimestamp: '2026-11-13T01:42:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'exact',
        location: 'Corvina Harbor Approach',
        description: '[Fictional] Vessel reports electrical reset complete; mentions no refrigeration malfunction.',
        entityKeys: ['albatross', 'corvina'],
        evidenceKeys: ['ev14'],
      },
      {
        key: 't07',
        title: 'MV Albatross Arrival at Corvina Berth 7 (Port Ledger)',
        category: 'movement',
        startTimestamp: '2026-11-13T02:00:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'minute',
        location: 'Port of Corvina — Berth 7',
        description: '[Fictional] Tugboat pilot and port manifest log vessel moored at Berth 7 at 02:00 WET.',
        entityKeys: ['albatross', 'corvina'],
        evidenceKeys: ['ev01', 'ev12'],
      },
      {
        key: 't08',
        title: 'Unscheduled Night Crane 3 Offloading (4 Containers)',
        category: 'incident',
        startTimestamp: '2026-11-13T02:25:00.000Z',
        endTimestamp: '2026-11-13T03:20:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'minute',
        location: 'Port of Corvina — Berth 7',
        description: '[Fictional] Four reefer units lifted onto unmarked trailers with floodlights dimmed; IoT door-open spike at 03:05 UTC.',
        entityKeys: ['albatross', 'corvina', 'kestrel'],
        evidenceKeys: ['ev11', 'ev13', 'ev18'],
      },
      {
        key: 't09',
        title: 'Emergency Cold-Chain Reroute Email Sent to Kestrel',
        category: 'communication',
        startTimestamp: '2026-11-13T06:40:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'exact',
        location: 'Email Relay',
        description: '[Fictional] Valen email claims compressor fault forced rerouting to Sable Freeport.',
        entityKeys: ['henrik', 'valen', 'kestrel', 'sable'],
        evidenceKeys: ['ev06'],
      },
      {
        key: 't10',
        title: 'Geneva Clearing Office Escrow Signing Meeting',
        category: 'sighting',
        startTimestamp: '2026-11-13T08:00:00.000Z',
        endTimestamp: '2026-11-13T10:30:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Zurich',
        timestampPrecision: 'exact',
        location: 'Geneva Clearing Office',
        description: '[Fictional] Physical lobby ledger (09:00–11:30 CET) logs Henrik Lindholm signing with Claire Beaumont.',
        entityKeys: ['henrik', 'claire', 'orchid', 'geneva'],
        evidenceKeys: ['ev07'],
      },
      {
        key: 't11',
        title: 'Berth 7 Gate Badge Access — Credential #VLN-044',
        category: 'sighting',
        startTimestamp: '2026-11-13T08:30:00.000Z',
        endTimestamp: '2026-11-13T10:45:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'exact',
        location: 'Port of Corvina — Berth 7',
        description: '[Fictional] Badge registered to Henrik Lindholm tapped at Berth 7 South simultaneously with Geneva meeting; CCTV shows hooded user.',
        entityKeys: ['henrik', 'corvina'],
        evidenceKeys: ['ev08', 'ev20'],
      },
      {
        key: 't12',
        title: 'Morning Customs Inspection — 4 Containers Unsealed',
        category: 'incident',
        startTimestamp: '2026-11-13T11:15:00.000Z',
        endTimestamp: '2026-11-13T12:30:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'minute',
        location: 'Port of Corvina — Berth 7',
        description: '[Fictional] Inspector Nadia Okafor documents KCL-4409 through KCL-4412 unsealed and missing pharmaceutical payload.',
        entityKeys: ['nadia', 'albatross', 'corvina', 'kestrel'],
        evidenceKeys: ['ev05'],
      },
      {
        key: 't13',
        title: 'EUR 1.42M Settlement Wire to Orchid Bay Trust',
        category: 'transaction',
        startTimestamp: '2026-11-13T15:20:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'Europe/Zurich',
        timestampPrecision: 'exact',
        location: 'Geneva Clearing Office',
        description: '[Fictional] Urgent transfer executed from Account CH93-0041-VALEN to Orchid Bay Trust.',
        entityKeys: ['account', 'valen', 'orchid', 'claire'],
        evidenceKeys: ['ev09'],
      },
      {
        key: 't14',
        title: 'MV Albatross Arrival at Corvina Berth 7 (Amended Filing)',
        category: 'movement',
        startTimestamp: '2026-11-15T14:00:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'hour',
        location: 'Port of Corvina — Berth 7',
        description: '[Fictional] Amended broker filing cites arrival 60 hours later than port authority ledger and tug witness.',
        entityKeys: ['albatross', 'henrik_dup', 'corvina'],
        evidenceKeys: ['ev10'],
      },
      {
        key: 't15',
        title: 'Sable Freeport Negative Inventory Certification',
        category: 'document_event',
        startTimestamp: '2026-11-20T10:00:00.000Z',
        endTimestamp: null,
        rawDateText: null,
        timezone: 'UTC',
        timestampPrecision: 'day',
        location: 'Sable Freeport Customs Annex',
        description: '[Fictional] Port authority certifies no KCL-44xx cold-chain containers were ever received at Sable Freeport.',
        entityKeys: ['sable', 'kestrel'],
        evidenceKeys: ['ev17', 'ev16'],
      },
      {
        key: 't16',
        title: 'Undated Orchid Bay Escrow Fee Memorandum',
        category: 'statement',
        startTimestamp: null,
        endTimestamp: null,
        rawDateText: 'Undated recovered draft',
        timezone: 'UNSPECIFIED',
        timestampPrecision: 'unknown',
        location: null,
        description: '[Fictional] Unanchored draft memo referencing escrow fee split; lacks trustworthy date metadata.',
        entityKeys: ['orchid', 'claire', 'valen'],
        evidenceKeys: ['ev21'],
      },
    ];

    const createdInvId = await db.transaction(async (tx) => {
      const [inv] = await tx
        .insert(investigations)
        .values({
          ownerId: userId,
          title: DEMO_INVESTIGATION_TITLE,
          description:
            'FICTIONAL DEMONSTRATION CASE — Investigating the unexplained disappearance of 4 cold-chain pharmaceutical containers (KCL-4409 to KCL-4412) aboard fictional vessel MV Albatross during an overnight call at Port of Corvina Berth 7. All names, organizations, locations, and records are entirely fictional.',
          objectives:
            '1) Reconstruct MV Albatross arrival and AIS blackout sequence across timezones.\n2) Audit conflicting badge access vs. Geneva alibi records for Henrik Lindholm.\n3) Trace the EUR 1.42M wire to Orchid Bay Trust.\n4) Compare competing hypotheses using diagnostic evidence.',
          category: 'osint_research',
          status: 'active',
          priority: 'high',
          progress: 60,
          isDemo: true,
        })
        .returning({ id: investigations.id });

      const invId = inv!.id;

      // Investigation tags
      for (const tName of ['fictional-demo', 'maritime', 'cold-chain', 'financial-trace']) {
        const [tRow] = await tx
          .insert(tags)
          .values({
            ownerId: userId,
            investigationId: null,
            name: tName,
            normalizedName: normalizeTagName(tName),
            color: deterministicTagColor(tName),
          })
          .returning({ id: tags.id });
        await tx
          .insert(investigationTags)
          .values({ investigationId: invId, tagId: tRow!.id })
          .onConflictDoNothing();
      }

      // Insert 14 entities
      const entIdByKey = new Map<string, string>();
      for (const seed of entitySeeds) {
        const [ins] = await tx
          .insert(entities)
          .values({
            investigationId: invId,
            entityType: seed.entityType,
            name: seed.name,
            aliases: seed.aliases,
            description: seed.description,
            attributes: seed.attributes,
            confidence: seed.confidence,
            sourceReliability: seed.sourceReliability,
            pinned: true,
            graphX: seed.graphX,
            graphY: seed.graphY,
            createdBy: userId,
          })
          .returning({ id: entities.id });
        entIdByKey.set(seed.key, ins!.id);
      }

      // Insert 22 evidence records + versions + extracted text + entity links + tags
      const evIdByKey = new Map<string, string>();
      const evTagCache = new Map<string, string>();
      for (let i = 0; i < evidenceSeeds.length; i += 1) {
        const seed = evidenceSeeds[i]!;
        const sha = seed.sharedHashGroup
          ? deterministicSha256(`obscura-demo-shared:${seed.sharedHashGroup}`)
          : deterministicSha256(`obscura-demo:${seed.key}:${seed.extractedText}`);
        const importedAt = new Date(Date.UTC(2026, 10, 14, 8, i * 3, 0));

        const [insEv] = await tx
          .insert(evidence)
          .values({
            investigationId: invId,
            createdBy: userId,
            evidenceType: seed.evidenceType,
            title: seed.title,
            description: seed.description,
            source: seed.source,
            originalFilename: seed.originalFilename,
            storageKey: null,
            fileSize: Buffer.byteLength(seed.extractedText, 'utf8'),
            mimeType: seed.originalFilename?.endsWith('.csv')
              ? 'text/csv'
              : seed.originalFilename?.endsWith('.pdf')
                ? 'application/pdf'
                : seed.originalFilename?.endsWith('.json')
                  ? 'application/json'
                  : 'text/plain',
            sha256Hash: sha,
            notes: 'Fictional demonstration evidence record.',
            provenance: {
              fictionalDemo: true,
              collectedBy: 'OBSCURA Demo Seeder',
              collectionMethod: 'Fictional Scenario Fixture',
            },
            processingStatus: 'completed',
            importedAt,
          })
          .returning({ id: evidence.id });

        const evId = insEv!.id;
        evIdByKey.set(seed.key, evId);

        await tx.insert(evidenceVersions).values({
          evidenceId: evId,
          versionNumber: 1,
          sha256Hash: sha,
          storageKey: null,
          fileSize: Buffer.byteLength(seed.extractedText, 'utf8'),
          mimeType: 'text/plain',
          changeReason: 'Fictional demonstration import',
          createdBy: userId,
        });

        await tx.insert(extractedContents).values({
          evidenceId: evId,
          processorName: 'demo-fixture-extractor',
          contentType: 'text/plain',
          extractedText: seed.extractedText,
          metadata: { fictionalDemo: true, charCount: seed.extractedText.length },
          status: 'completed',
        });

        for (const tName of seed.tags) {
          const norm = normalizeTagName(tName);
          let tagId = evTagCache.get(norm);
          if (!tagId) {
            const [tRow] = await tx
              .insert(tags)
              .values({
                ownerId: userId,
                investigationId: invId,
                name: tName,
                normalizedName: norm,
                color: deterministicTagColor(tName),
              })
              .returning({ id: tags.id });
            tagId = tRow!.id;
            evTagCache.set(norm, tagId);
          }
          await tx
            .insert(evidenceTags)
            .values({ evidenceId: evId, tagId })
            .onConflictDoNothing();
        }

        for (const eKey of seed.entityKeys) {
          const entId = entIdByKey.get(eKey);
          if (entId) {
            await tx
              .insert(evidenceEntities)
              .values({ evidenceId: evId, entityId: entId })
              .onConflictDoNothing();
          }
        }
      }

      // Insert 18 Typed Relationships
      const relSeeds: Array<{
        src: string;
        tgt: string;
        type: RelationshipType;
        desc: string;
        evKeys: string[];
        assessment?: 'unverified' | 'corroborated' | 'disputed' | 'confirmed';
      }> = [
        { src: 'henrik', tgt: 'valen', type: 'WORKED_FOR', desc: 'Logistics Director', evKeys: ['ev01', 'ev06'], assessment: 'confirmed' },
        { src: 'albatross', tgt: 'valen', type: 'OWNED_BY', desc: 'Commercial operator', evKeys: ['ev01'], assessment: 'confirmed' },
        { src: 'tomasz', tgt: 'albatross', type: 'WORKED_FOR', desc: 'Chief Engineer', evKeys: ['ev04'], assessment: 'confirmed' },
        { src: 'transponder', tgt: 'albatross', type: 'LOCATED_AT', desc: 'Installed primary AIS unit', evKeys: ['ev03', 'ev04'], assessment: 'confirmed' },
        { src: 'albatross', tgt: 'corvina', type: 'LOCATED_AT', desc: 'Moored overnight Nov 13', evKeys: ['ev01', 'ev12', 'ev14'], assessment: 'confirmed' },
        { src: 'nadia', tgt: 'corvina', type: 'WORKED_FOR', desc: 'Assigned customs inspector', evKeys: ['ev05'], assessment: 'confirmed' },
        { src: 'kestrel', tgt: 'albatross', type: 'CONNECTED_TO', desc: 'Shipper of 12 cold-chain containers', evKeys: ['ev01', 'ev13', 'ev22'], assessment: 'confirmed' },
        { src: 'claire', tgt: 'orchid', type: 'WORKED_FOR', desc: 'Nominee director / signatory', evKeys: ['ev07', 'ev15'], assessment: 'corroborated' },
        { src: 'orchid', tgt: 'geneva', type: 'LOCATED_AT', desc: 'Registered clearing office', evKeys: ['ev15'], assessment: 'corroborated' },
        { src: 'account', tgt: 'valen', type: 'OWNED_BY', desc: 'Corporate settlement IBAN', evKeys: ['ev09'], assessment: 'corroborated' },
        { src: 'account', tgt: 'orchid', type: 'SENT_TO', desc: 'EUR 1.42M wire Nov 13', evKeys: ['ev09'], assessment: 'corroborated' },
        { src: 'henrik', tgt: 'claire', type: 'KNOWN_ASSOCIATE', desc: 'Met at Geneva Clearing Office Nov 13', evKeys: ['ev07'], assessment: 'corroborated' },
        { src: 'henrik', tgt: 'geneva', type: 'LOCATED_AT', desc: 'Flight LX-2081 & lobby sign-in', evKeys: ['ev07', 'ev19'], assessment: 'corroborated' },
        { src: 'henrik', tgt: 'corvina', type: 'SUPPORTS', desc: 'Badge #VLN-044 swipe logged at Gate 7', evKeys: ['ev08'], assessment: 'disputed' },
        { src: 'henrik', tgt: 'corvina', type: 'CONTRADICTS', desc: 'Gate 7 CCTV profile & Geneva flight contradict physical presence', evKeys: ['ev19', 'ev20'], assessment: 'corroborated' },
        { src: 'henrik_dup', tgt: 'sable', type: 'MENTIONED_IN', desc: 'Named signatory on amended Sable filing', evKeys: ['ev10'], assessment: 'disputed' },
        { src: 'valen', tgt: 'kestrel', type: 'SENT_TO', desc: 'Sent emergency reroute notice email', evKeys: ['ev06'], assessment: 'confirmed' },
        { src: 'tomasz', tgt: 'transponder', type: 'PARTICIPATED_IN', desc: 'Inspected manually toggled breaker B-14', evKeys: ['ev04'], assessment: 'corroborated' },
      ];

      for (const r of relSeeds) {
        await tx.insert(relationships).values({
          investigationId: invId,
          sourceEntityId: entIdByKey.get(r.src)!,
          targetEntityId: entIdByKey.get(r.tgt)!,
          relationshipType: r.type,
          description: `[Fictional] ${r.desc}`,
          directionality: 'directed',
          confidence: r.assessment === 'confirmed' ? 'high' : 'medium',
          assessmentStatus: r.assessment ?? 'unverified',
          supportingEvidenceIds: r.evKeys.map((k) => evIdByKey.get(k)!),
          createdBy: userId,
        });
      }

      // Insert 16 Timeline Events + evidence_events links
      const evtIdByKey = new Map<string, string>();
      for (const seed of eventSeeds) {
        const mappedEnts = seed.entityKeys.map((k) => entIdByKey.get(k)!);
        const mappedEvs = seed.evidenceKeys.map((k) => evIdByKey.get(k)!);

        const [insEvt] = await tx
          .insert(events)
          .values({
            investigationId: invId,
            title: seed.title,
            description: seed.description,
            category: seed.category,
            startTimestamp: seed.startTimestamp ? new Date(seed.startTimestamp) : null,
            endTimestamp: seed.endTimestamp ? new Date(seed.endTimestamp) : null,
            rawDateText: seed.rawDateText,
            timezone: seed.timezone,
            timestampPrecision: seed.timestampPrecision,
            location: seed.location,
            associatedEntityIds: mappedEnts,
            supportingEvidenceIds: mappedEvs,
            sourceReliability: 'usually_reliable',
            confidence: seed.timestampPrecision === 'unknown' ? 'low' : 'high',
            createdBy: userId,
          })
          .returning({ id: events.id });

        evtIdByKey.set(seed.key, insEvt!.id);

        for (const evId of mappedEvs) {
          await tx
            .insert(evidenceEvents)
            .values({ evidenceId: evId, eventId: insEvt!.id })
            .onConflictDoNothing();
        }
      }

      // Insert 4 Epistemically Classified Analyst Notes
      const demoNotes: Array<{ title: string; content: string; label: EpistemicLabel }> = [
        {
          title: 'Fictional Case Briefing — Origin & Scope',
          content:
            'Everything in this case is invented. It is here to try things out: open the files, follow the connections, read the timeline in different time zones, settle the conflicts and compare the theories.',
          label: 'source_reported',
        },
        {
          title: 'Observation: Badge #VLN-044 Proxy Usage',
          content:
            'Comparing airline manifest LX-2081 (EV-019), Geneva sign-in sheet (EV-007), and Gate 7 CCTV still (EV-020) indicates Henrik Lindholm was physically in Geneva while a proxy used his Corvina port badge.',
          label: 'observation',
        },
        {
          title: 'Assumption: IoT Sensor Clocks Synchronized to UTC',
          content:
            'Current timeline correlation assumes Kestrel container temperature loggers (EV-013) report accurate UTC timestamps without clock drift.',
          label: 'assumption',
        },
        {
          title: 'Inference: Reroute Claim Inconsistent with IoT & Sable Records',
          content:
            'The Valen reroute email (EV-006) claims a refrigeration failure and Sable Freeport transfer, yet Kestrel IoT logs (EV-013) show stable -20C cooling and Sable Freeport (EV-017) certified zero receipt.',
          label: 'inference',
        },
      ];

      await tx.insert(investigationNotes).values(
        demoNotes.map((n) => ({
          investigationId: invId,
          authorId: userId,
          title: n.title,
          content: n.content,
          epistemicLabel: n.label,
        })),
      );

      // Insert 1 Custom Contradiction Rule (Sealed vs Unsealed Albatross)
      await tx.insert(analysisRules).values({
        investigationId: invId,
        createdBy: userId,
        name: 'Albatross Container Seal Discrepancy',
        description:
          'Flags pairs of records referencing MV Albatross that report conflicting container seal status ("sealed" vs "unsealed").',
        ruleKind: 'keyword_cooccurrence_conflict',
        severity: 'high',
        enabled: true,
        config: { subjectKeyword: 'albatross', termA: 'sealed', termB: 'unsealed' },
        falsePositiveGuidance:
          'Containers may be legally unsealed during authorized customs inspection; verify timestamps.',
      });

      // Insert 3 Competing Hypotheses with Diagnostic Evidence Links
      const hypSeeds: Array<{
        title: string;
        description: string;
        status: HypothesisStatus;
        assumptions: string[];
        questions: string[];
        assessment: string;
        entityKeys: string[];
        eventKeys: string[];
        links: Array<{ evKey: string; stance: HypothesisEvidenceStance; notes: string }>;
      }> = [
        {
          title: 'H1: Coordinated Off-Manifest Transshipment at Corvina Berth 7',
          description:
            '[Fictional] Four pharmaceutical containers were intentionally offloaded onto unmarked road trailers during the AIS blackout and night crane window, financed via Orchid Bay Trust while a proxy used Lindholm’s port badge.',
          status: 'under_review',
          assumptions: [
            'Crane 3 operator acted on unauthorized dispatch instructions',
            'EUR 1.42M wire to Orchid Bay Trust was compensation for diversion logistics',
          ],
          questions: [
            'Who physically possessed Badge #VLN-044 at Gate 7 at 08:30 WET?',
            'Where did the unmarked flatbed trailers exit Corvina port perimeter?',
          ],
          assessment:
            'Consistent with AIS manual breaker toggle, Crane 3 telemetry, IoT door-open spike, Sable negative receipt, and Orchid Bay Trust wire. Requires identification of Gate 7 proxy.',
          entityKeys: ['henrik', 'albatross', 'orchid', 'corvina'],
          eventKeys: ['t05', 't08', 't11', 't13'],
          links: [
            { evKey: 'ev13', stance: 'supports', notes: 'IoT door-open spike at 03:05 UTC inside Corvina matches Crane 3 lifts and refutes compressor fault.' },
            { evKey: 'ev17', stance: 'supports', notes: 'Sable Freeport certifies zero containers arrived, refuting the reroute narrative.' },
            { evKey: 'ev04', stance: 'supports', notes: 'AIS breaker B-14 found manually toggled rather than thermally tripped.' },
            { evKey: 'ev09', stance: 'supports', notes: 'EUR 1.42M wire to newly incorporated Orchid Bay Trust hours after incident.' },
            { evKey: 'ev19', stance: 'contextual', notes: 'Shows Henrik Lindholm was in Geneva, implying proxy badge usage rather than direct pier presence.' },
          ],
        },
        {
          title: 'H2: Authorized Emergency Cold-Chain Rerouting with Delayed Paperwork',
          description:
            '[Fictional] MV Albatross suffered a legitimate refrigeration failure, prompting Valen Maritime Holdings to transfer 4 containers to Sable Freeport under emergency charter while clerical filing lagged.',
          status: 'challenged',
          assumptions: [
            'Sable Freeport inventory system missed logging emergency arrival',
            'Reefer fault went unreported on VHF Channel 16 by oversight',
          ],
          questions: [
            'Why did Kestrel IoT temperature sensors show steady -20.1C until the Corvina door-open event?',
          ],
          assessment:
            'Heavily challenged by three independent primary records: continuous -20.1C IoT telemetry, VHF Ch 16 silence on any reefer issue, and official Sable Freeport negative receipt.',
          entityKeys: ['valen', 'sable', 'albatross'],
          eventKeys: ['t09', 't14', 't15'],
          links: [
            { evKey: 'ev06', stance: 'supports', notes: 'Valen email explicitly cites emergency reefer reroute to Sable Freeport.' },
            { evKey: 'ev13', stance: 'contradicts', notes: 'Continuous -20.1C readings disprove claimed compressor failure.' },
            { evKey: 'ev17', stance: 'contradicts', notes: 'Sable Freeport port authority formally certifies zero receipt of KCL-44xx containers.' },
            { evKey: 'ev04', stance: 'contradicts', notes: 'Manual toggle of AIS breaker is unexplained by an authorized reroute.' },
          ],
        },
        {
          title: 'H3: Phantom Cargo Billing Fraud (Containers Never Physically Loaded)',
          description:
            '[Fictional] The missing 4 pharmaceutical containers were never packed or loaded onto MV Albatross at origin; the berth discrepancy reflects an origin-side insurance fraud scheme.',
          status: 'challenged',
          assumptions: [
            'Origin weighbridge logs were forged before departure',
            'Crane 3 lifts moved empty decoy boxes',
          ],
          questions: [
            'Could origin weighbridge calibration records independently verify Kestrel loading?',
          ],
          assessment:
            'Directly contradicted by certified origin weighbridge logs showing 18.4t–19.1t gross weights and active internal IoT thermal sensors traveling with MV Albatross to Corvina.',
          entityKeys: ['kestrel', 'albatross'],
          eventKeys: ['t02', 't08'],
          links: [
            { evKey: 'ev22', stance: 'contradicts', notes: 'Certified origin weighbridge confirms full 18–19t gross weight on all 12 containers.' },
            { evKey: 'ev13', stance: 'contradicts', notes: 'Active thermal telemetry inside KCL-4409–4412 transmitted continuously from vessel.' },
            { evKey: 'ev16', stance: 'contextual', notes: 'EUR 4.8M insurance claim establishes financial materiality but does not indicate origin fraud.' },
          ],
        },
      ];

      for (const h of hypSeeds) {
        const rev1 = buildHypothesisRevisionEntry({
          previousRevisions: [],
          beforeState: null,
          afterState: { title: h.title, status: h.status },
          actorId: userId,
          actorName,
          explicitSummary: 'Fictional demonstration hypothesis seeded',
          snapshot: {
            title: h.title,
            status: h.status,
            epistemicCategory: 'hypothesis',
            assumptionsCount: h.assumptions.length,
            unresolvedQuestionsCount: h.questions.length,
            supportingEvidenceCount: h.links.filter((l) => l.stance === 'supports').length,
            contradictingEvidenceCount: h.links.filter((l) => l.stance === 'contradicts').length,
            investigatorAssessment: h.assessment,
          },
        });

        const [insHyp] = await tx
          .insert(hypotheses)
          .values({
            investigationId: invId,
            title: h.title,
            description: h.description,
            status: h.status,
            epistemicCategory: 'hypothesis',
            assumptions: h.assumptions,
            unresolvedQuestions: h.questions,
            relatedEntityIds: h.entityKeys.map((k) => entIdByKey.get(k)!),
            relatedEventIds: h.eventKeys.map((k) => evtIdByKey.get(k)!),
            investigatorAssessment: h.assessment,
            revisionHistory: [rev1 as unknown as Record<string, unknown>],
            createdBy: userId,
          })
          .returning({ id: hypotheses.id });

        await tx.insert(hypothesisEvidence).values(
          h.links.map((l) => ({
            hypothesisId: insHyp!.id,
            evidenceId: evIdByKey.get(l.evKey)!,
            stance: l.stance,
            notes: l.notes,
            createdBy: userId,
          })),
        );
      }

      await this.auditService.record(
        {
          investigationId: invId,
          actorId: userId,
          actionType: auditAction,
          targetType: 'investigation',
          targetId: invId,
          afterState: {
            title: DEMO_INVESTIGATION_TITLE,
            isDemo: true,
            evidenceCount: evidenceSeeds.length,
            entityCount: entitySeeds.length,
            eventCount: eventSeeds.length,
            hypothesisCount: hypSeeds.length,
          },
          metadata: { investigationTitle: DEMO_INVESTIGATION_TITLE, fictionalDemo: true },
        },
        tx,
      );

      return invId;
    });

    // Execute real deterministic contradiction analysis on the freshly seeded demo case!
    const runResult = await this.analysisService.runAnalysis(userId, createdInvId);

    // Pre-review one inconsistency as "confirmed" to showcase audited analyst triage alongside unresolved items
    const impossibleLoc = runResult.inconsistencies.find(
      (i) => i.ruleId === 'rule.temporal.impossible_location',
    );
    if (impossibleLoc) {
      await this.analysisService.reviewInconsistency(userId, createdInvId, impossibleLoc.id, {
        status: 'confirmed',
        reviewNotes:
          '[Fictional Demo Triage] Confirmed impossible physical overlap: Flight LX-2081 & Geneva sign-in place Lindholm in Geneva while Gate 7 CCTV shows a hooded proxy tapping Badge #VLN-044.',
      });
    }

    return {
      investigationId: createdInvId,
      title: DEMO_INVESTIGATION_TITLE,
      alreadyExisted: false,
      counts: {
        evidence: evidenceSeeds.length,
        entities: entitySeeds.length,
        relationships: 18,
        events: eventSeeds.length,
        hypotheses: 3,
        inconsistencies: runResult.inconsistencies.length,
        notes: 4,
      },
    };
  }
}
