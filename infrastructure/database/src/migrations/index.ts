export interface SqlMigration {
  readonly id: string;
  readonly statements: readonly string[];
}

export const MIGRATIONS: readonly SqlMigration[] = [
  {
    id: '0001_initial_schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'investigator',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON users (email)`,

      `CREATE TABLE IF NOT EXISTS sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        csrf_token TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        revoked_at TIMESTAMPTZ
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_unique_idx ON sessions (token_hash)`,
      `CREATE INDEX IF NOT EXISTS sessions_user_expires_idx ON sessions (user_id, expires_at)`,

      `CREATE TABLE IF NOT EXISTS investigations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        objectives TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'general',
        status TEXT NOT NULL DEFAULT 'active',
        priority TEXT NOT NULL DEFAULT 'medium',
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        archived_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS investigations_owner_status_updated_idx ON investigations (owner_id, status, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS investigations_demo_idx ON investigations (is_demo)`,

      `CREATE TABLE IF NOT EXISTS investigation_notes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        epistemic_label TEXT NOT NULL DEFAULT 'observation',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS investigation_notes_inv_updated_idx ON investigation_notes (investigation_id, updated_at DESC)`,

      `CREATE TABLE IF NOT EXISTS evidence (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        evidence_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        original_filename TEXT,
        storage_key TEXT,
        file_size BIGINT,
        mime_type TEXT,
        sha256_hash TEXT,
        notes TEXT NOT NULL DEFAULT '',
        provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
        processing_status TEXT NOT NULL DEFAULT 'pending',
        processing_error TEXT,
        imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS evidence_inv_imported_idx ON evidence (investigation_id, imported_at DESC)`,
      `CREATE INDEX IF NOT EXISTS evidence_sha256_idx ON evidence (sha256_hash)`,

      `CREATE TABLE IF NOT EXISTS evidence_versions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        sha256_hash TEXT,
        storage_key TEXT,
        file_size BIGINT,
        mime_type TEXT,
        change_reason TEXT NOT NULL DEFAULT 'Initial import',
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS evidence_versions_unique_idx ON evidence_versions (evidence_id, version_number)`,

      `CREATE TABLE IF NOT EXISTS extracted_contents (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        processor_name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        extracted_text TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        status TEXT NOT NULL DEFAULT 'completed',
        error_message TEXT,
        extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS extracted_contents_evidence_proc_idx ON extracted_contents (evidence_id, processor_name)`,

      `CREATE TABLE IF NOT EXISTS entities (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL,
        name TEXT NOT NULL,
        aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
        description TEXT NOT NULL DEFAULT '',
        attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
        confidence TEXT NOT NULL DEFAULT 'unassessed',
        source_reliability TEXT NOT NULL DEFAULT 'unassessed',
        pinned BOOLEAN NOT NULL DEFAULT FALSE,
        graph_x DOUBLE PRECISION,
        graph_y DOUBLE PRECISION,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS entities_inv_type_idx ON entities (investigation_id, entity_type)`,
      `CREATE INDEX IF NOT EXISTS entities_inv_name_idx ON entities (investigation_id, name)`,

      `CREATE TABLE IF NOT EXISTS relationships (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        source_entity_id UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        target_entity_id UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        relationship_type TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        directionality TEXT NOT NULL DEFAULT 'directed',
        confidence TEXT NOT NULL DEFAULT 'unassessed',
        assessment_status TEXT NOT NULL DEFAULT 'unverified',
        provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
        notes TEXT NOT NULL DEFAULT '',
        supporting_evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS relationships_inv_type_idx ON relationships (investigation_id, relationship_type)`,
      `CREATE INDEX IF NOT EXISTS relationships_source_idx ON relationships (source_entity_id)`,
      `CREATE INDEX IF NOT EXISTS relationships_target_idx ON relationships (target_entity_id)`,

      `CREATE TABLE IF NOT EXISTS events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'general',
        start_timestamp TIMESTAMPTZ,
        end_timestamp TIMESTAMPTZ,
        raw_date_text TEXT,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        timestamp_precision TEXT NOT NULL DEFAULT 'exact',
        location TEXT,
        associated_entity_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        supporting_evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        source_reliability TEXT NOT NULL DEFAULT 'unassessed',
        confidence TEXT NOT NULL DEFAULT 'unassessed',
        notes TEXT NOT NULL DEFAULT '',
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS events_inv_start_idx ON events (investigation_id, start_timestamp)`,

      `CREATE TABLE IF NOT EXISTS hypotheses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'proposed',
        epistemic_category TEXT NOT NULL DEFAULT 'hypothesis',
        assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
        unresolved_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
        related_entity_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        related_event_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        investigator_assessment TEXT NOT NULL DEFAULT '',
        revision_history JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS hypotheses_inv_status_idx ON hypotheses (investigation_id, status)`,

      `CREATE TABLE IF NOT EXISTS hypothesis_evidence (
        hypothesis_id UUID NOT NULL REFERENCES hypotheses(id) ON DELETE CASCADE,
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE RESTRICT,
        stance TEXT NOT NULL DEFAULT 'supports',
        notes TEXT NOT NULL DEFAULT '',
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (hypothesis_id, evidence_id)
      )`,

      `CREATE TABLE IF NOT EXISTS inconsistencies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'medium',
        status TEXT NOT NULL DEFAULT 'unresolved',
        summary TEXT NOT NULL,
        explanation TEXT NOT NULL,
        affected_records JSONB NOT NULL DEFAULT '[]'::jsonb,
        differing_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
        supporting_evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        review_notes TEXT NOT NULL DEFAULT '',
        reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS inconsistencies_inv_status_sev_idx ON inconsistencies (investigation_id, status, severity)`,

      `CREATE TABLE IF NOT EXISTS audit_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID REFERENCES investigations(id) ON DELETE SET NULL,
        actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
        action_type TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        before_state JSONB,
        after_state JSONB,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS audit_events_inv_created_idx ON audit_events (investigation_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS audit_events_actor_created_idx ON audit_events (actor_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS audit_events_action_idx ON audit_events (action_type)`,

      `CREATE TABLE IF NOT EXISTS tags (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        investigation_id UUID REFERENCES investigations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#5B8DEF',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS tags_owner_norm_idx ON tags (owner_id, normalized_name)`,
      `CREATE INDEX IF NOT EXISTS tags_inv_norm_idx ON tags (investigation_id, normalized_name)`,

      `CREATE TABLE IF NOT EXISTS investigation_tags (
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (investigation_id, tag_id)
      )`,

      `CREATE TABLE IF NOT EXISTS evidence_tags (
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (evidence_id, tag_id)
      )`,

      `CREATE TABLE IF NOT EXISTS entity_tags (
        entity_id UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (entity_id, tag_id)
      )`,

      `CREATE TABLE IF NOT EXISTS evidence_entities (
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        entity_id UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        PRIMARY KEY (evidence_id, entity_id)
      )`,

      `CREATE TABLE IF NOT EXISTS evidence_events (
        evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
        event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        PRIMARY KEY (evidence_id, event_id)
      )`,
    ],
  },
  {
    id: '0002_phase5_analysis_rules',
    statements: [
      `ALTER TABLE inconsistencies ADD COLUMN IF NOT EXISTS fingerprint TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE inconsistencies ADD COLUMN IF NOT EXISTS false_positive_considerations TEXT NOT NULL DEFAULT ''`,
      `CREATE INDEX IF NOT EXISTS inconsistencies_inv_fingerprint_idx ON inconsistencies (investigation_id, fingerprint)`,
      `CREATE TABLE IF NOT EXISTS analysis_rules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        rule_kind TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'medium',
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        config JSONB NOT NULL DEFAULT '{}'::jsonb,
        false_positive_guidance TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS analysis_rules_inv_enabled_idx ON analysis_rules (investigation_id, enabled)`,
    ],
  },
];
