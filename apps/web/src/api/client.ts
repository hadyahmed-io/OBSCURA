import type {
  AnalysisRunResult,
  ApiErrorPayload,
  AuditEventRecord,
  AuthSessionPayload,
  ChangePasswordInput,
  CommandCenterSummary,
  CreateCustomRuleInput,
  CreateEntityInput,
  CreateHypothesisInput,
  CreateInvestigationInput,
  CreateManualEvidenceInput,
  CreateNoteInput,
  CreateRelationshipInput,
  CreateTimelineEventInput,
  CustomAnalysisRuleRecord,
  DemoSeedResult,
  DuplicateInvestigationInput,
  EntityDetail,
  EntitySummary,
  EvidenceDetail,
  EvidenceIntegrityCheckResult,
  EvidenceSummary,
  GlobalSearchResponse,
  HypothesisDetail,
  HypothesisRecord,
  InconsistencyRecord,
  InvestigationAnalysisPayload,
  InvestigationBackupArchive,
  InvestigationDetail,
  InvestigationGraphPayload,
  InvestigationHypothesesPayload,
  InvestigationNoteRecord,
  InvestigationReportDocument,
  InvestigationSummary,
  InvestigationTimelinePayload,
  LinkEvidenceEntityInput,
  LinkEvidenceEventInput,
  LinkHypothesisEvidenceInput,
  LinkedEntityRef,
  LinkedEventRef,
  LoginInput,
  PaginatedResult,
  RegisterInput,
  RelationshipRecord,
  ReportSectionSelection,
  ReviewInconsistencyInput,
  SaveGraphLayoutInput,
  SearchSuggestionResponse,
  TimelineEventDetail,
  TimelineEventRecord,
  UpdateCustomRuleInput,
  UpdateEntityInput,
  UpdateEvidenceInput,
  UpdateHypothesisInput,
  UpdateInvestigationInput,
  UpdateNoteInput,
  UpdateRelationshipInput,
  UpdateTimelineEventInput,
} from '@obscura/shared';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let activeCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  activeCsrfToken = token;
}

export interface SessionListItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  databaseDriver: 'postgres' | 'pglite';
  uptimeSeconds: number;
  timestamp: string;
}

/** Called when the server says a session that was in use is no longer valid. */
let onSessionEnded: (() => void) | null = null;

export function setSessionEndedHandler(handler: (() => void) | null): void {
  onSessionEnded = handler;
}

/** `fetch`, with an unreachable server reported as a normal, readable error. */
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { credentials: 'include', ...init });
  } catch {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'The Obscura server did not answer. Check that it is running, then try again.',
    );
  }
}

/** Something was saved. The rail listens, so its counts are never out of date. */
function announceChange(): void {
  window.dispatchEvent(new Event('obscura:saved'));
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** Turns a failed response into an error, whatever the body looks like. */
function toError(response: Response, text: string, fallback: string): ApiClientError {
  const parsed = parseJson(text);
  const payload = parsed.ok ? (parsed.value as ApiErrorPayload | null) : null;
  if (response.status === 401) onSessionEnded?.();
  return new ApiClientError(
    response.status,
    payload?.error?.code ?? 'HTTP_ERROR',
    payload?.error?.message ?? `${fallback} (error ${response.status}).`,
    payload?.error?.details,
  );
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  const text = await response.text();
  if (!response.ok) throw toError(response, text, fallback);
  const parsed = parseJson(text);
  if (!parsed.ok) {
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      'The answer did not come from the Obscura server. Check your connection, then try again.',
    );
  }
  return parsed.value as T;
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | undefined | null>;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  let url = path;

  if (options.query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) {
      url = `${path}?${qs}`;
    }
  }

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && activeCsrfToken) {
    headers['X-CSRF-Token'] = activeCsrfToken;
  }

  const response = await send(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const result = await readResponse<T>(response, 'The request failed');
  if (method !== 'GET') announceChange();
  return result;
}

/** Reads the file name, preferring the UTF-8 form so Arabic and accented names survive. */
function filenameFromHeader(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      // Fall through to the plain form.
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null;
}

export const api = {
  health: () => request<HealthResponse>('/api/v1/health'),

  auth: {
    me: () => request<AuthSessionPayload>('/api/v1/auth/me'),
    register: (body: RegisterInput) =>
      request<AuthSessionPayload>('/api/v1/auth/register', { method: 'POST', body }),
    login: (body: LoginInput) =>
      request<AuthSessionPayload>('/api/v1/auth/login', { method: 'POST', body }),
    logout: () => request<{ ok: true }>('/api/v1/auth/logout', { method: 'POST' }),
    sessions: () => request<{ sessions: SessionListItem[] }>('/api/v1/auth/sessions'),
    revokeSession: (sessionId: string) =>
      request<{ ok: true }>(`/api/v1/auth/sessions/${sessionId}`, { method: 'DELETE' }),
    changePassword: (body: ChangePasswordInput) =>
      request<{ ok: true }>('/api/v1/auth/change-password', { method: 'POST', body }),
  },

  dashboard: {
    get: () => request<CommandCenterSummary>('/api/v1/dashboard'),
  },

  search: {
    query: (
      q: string,
      options?:
        | string
        | {
            investigationId?: string;
            recordType?: string;
            entityType?: string;
            fuzzy?: boolean;
            limit?: number;
          },
    ) => {
      const normalized =
        typeof options === 'string' ? { investigationId: options } : (options ?? {});
      return request<GlobalSearchResponse>('/api/v1/search', {
        query: {
          q,
          investigationId: normalized.investigationId,
          recordType: normalized.recordType,
          entityType: normalized.entityType,
          fuzzy:
            normalized.fuzzy !== undefined ? (normalized.fuzzy ? 'true' : 'false') : undefined,
          limit: normalized.limit,
        },
      });
    },
    suggest: (prefix: string, limit = 8) =>
      request<SearchSuggestionResponse>('/api/v1/search/suggest', {
        query: { prefix, limit },
      }),
  },

  analysis: {
    getInvestigation: (investigationId: string) =>
      request<InvestigationAnalysisPayload>(`/api/v1/investigations/${investigationId}/analysis`),

    listInconsistencies: (query?: {
      investigationId?: string;
      status?: string;
      severity?: string;
      ruleId?: string;
      search?: string;
    }) => request<InconsistencyRecord[]>('/api/v1/inconsistencies', { query }),

    run: (investigationId: string) =>
      request<AnalysisRunResult>(`/api/v1/investigations/${investigationId}/analysis/run`, {
        method: 'POST',
      }),

    reviewInconsistency: (
      investigationId: string,
      inconsistencyId: string,
      body: ReviewInconsistencyInput,
    ) =>
      request<InconsistencyRecord>(
        `/api/v1/investigations/${investigationId}/inconsistencies/${inconsistencyId}`,
        { method: 'PATCH', body },
      ),

    createRule: (investigationId: string, body: CreateCustomRuleInput) =>
      request<CustomAnalysisRuleRecord>(`/api/v1/investigations/${investigationId}/rules`, {
        method: 'POST',
        body,
      }),

    updateRule: (investigationId: string, ruleId: string, body: UpdateCustomRuleInput) =>
      request<CustomAnalysisRuleRecord>(
        `/api/v1/investigations/${investigationId}/rules/${ruleId}`,
        { method: 'PATCH', body },
      ),

    deleteRule: (investigationId: string, ruleId: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${investigationId}/rules/${ruleId}`, {
        method: 'DELETE',
      }),
  },

  audit: {
    list: (query?: {
      investigationId?: string;
      actionType?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    }) => request<PaginatedResult<AuditEventRecord>>('/api/v1/audit', { query }),
  },

  hypotheses: {
    getInvestigation: (investigationId: string) =>
      request<InvestigationHypothesesPayload>(`/api/v1/investigations/${investigationId}/hypotheses`),

    list: (query?: {
      investigationId?: string;
      status?: string;
      epistemicCategory?: string;
      search?: string;
    }) => request<HypothesisRecord[]>('/api/v1/hypotheses', { query }),

    get: (investigationId: string, hypothesisId: string) =>
      request<HypothesisDetail>(`/api/v1/investigations/${investigationId}/hypotheses/${hypothesisId}`),

    create: (investigationId: string, body: CreateHypothesisInput) =>
      request<HypothesisDetail>(`/api/v1/investigations/${investigationId}/hypotheses`, {
        method: 'POST',
        body,
      }),

    update: (investigationId: string, hypothesisId: string, body: UpdateHypothesisInput) =>
      request<HypothesisDetail>(
        `/api/v1/investigations/${investigationId}/hypotheses/${hypothesisId}`,
        { method: 'PATCH', body },
      ),

    remove: (investigationId: string, hypothesisId: string) =>
      request<{ ok: true }>(
        `/api/v1/investigations/${investigationId}/hypotheses/${hypothesisId}`,
        { method: 'DELETE' },
      ),

    linkEvidence: (
      investigationId: string,
      hypothesisId: string,
      body: LinkHypothesisEvidenceInput,
    ) =>
      request<HypothesisDetail>(
        `/api/v1/investigations/${investigationId}/hypotheses/${hypothesisId}/evidence`,
        { method: 'PUT', body },
      ),

    unlinkEvidence: (investigationId: string, hypothesisId: string, evidenceId: string) =>
      request<HypothesisDetail>(
        `/api/v1/investigations/${investigationId}/hypotheses/${hypothesisId}/evidence/${evidenceId}`,
        { method: 'DELETE' },
      ),
  },

  reports: {
    preview: (investigationId: string) =>
      request<InvestigationReportDocument>(`/api/v1/investigations/${investigationId}/report`),

    downloadBlob: async (
      url: string,
      fallbackFilename: string,
    ): Promise<{ filename: string; byteLength: number }> => {
      const response = await send(url, { method: 'GET' });
      if (!response.ok) {
        throw toError(response, await response.text().catch(() => ''), 'The download failed');
      }
      const blob = await response.blob();
      const filename =
        filenameFromHeader(response.headers.get('content-disposition')) ?? fallbackFilename;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
      return { filename, byteLength: blob.size };
    },

    downloadJson: (investigationId: string) =>
      api.reports.downloadBlob(
        `/api/v1/investigations/${investigationId}/report/json`,
        `obscura-report-${investigationId.slice(0, 8)}.json`,
      ),

    downloadPdf: (investigationId: string, sections: Partial<ReportSectionSelection> = {}) => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(sections)) {
        if (v !== undefined) params.set(k, v ? 'true' : 'false');
      }
      const qs = params.toString();
      return api.reports.downloadBlob(
        `/api/v1/investigations/${investigationId}/report/pdf${qs ? `?${qs}` : ''}`,
        `obscura-report-${investigationId.slice(0, 8)}.pdf`,
      );
    },

    downloadBackup: (investigationId: string) =>
      api.reports.downloadBlob(
        `/api/v1/investigations/${investigationId}/backup`,
        `obscura-backup-${investigationId.slice(0, 8)}.json`,
      ),

    restoreBackup: (archive: InvestigationBackupArchive | Record<string, unknown>) =>
      request<InvestigationDetail>('/api/v1/investigations/restore', {
        method: 'POST',
        body: archive,
      }),
  },

  demo: {
    seed: () => request<DemoSeedResult>('/api/v1/demo/seed', { method: 'POST' }),
    reset: () => request<DemoSeedResult>('/api/v1/demo/reset', { method: 'POST' }),
  },

  investigations: {
    list: (query?: {
      search?: string;
      status?: string;
      category?: string;
      priority?: string;
      tag?: string;
      sortBy?: string;
      sortOrder?: string;
      page?: number;
      pageSize?: number;
    }) => request<PaginatedResult<InvestigationSummary>>('/api/v1/investigations', { query }),
    create: (body: CreateInvestigationInput) =>
      request<InvestigationDetail>('/api/v1/investigations', { method: 'POST', body }),
    get: (id: string) => request<InvestigationDetail>(`/api/v1/investigations/${id}`),
    update: (id: string, body: UpdateInvestigationInput) =>
      request<InvestigationDetail>(`/api/v1/investigations/${id}`, { method: 'PATCH', body }),
    archive: (id: string) =>
      request<InvestigationDetail>(`/api/v1/investigations/${id}/archive`, { method: 'POST' }),
    reopen: (id: string) =>
      request<InvestigationDetail>(`/api/v1/investigations/${id}/reopen`, { method: 'POST' }),
    duplicate: (id: string, body: DuplicateInvestigationInput) =>
      request<InvestigationDetail>(`/api/v1/investigations/${id}/duplicate`, {
        method: 'POST',
        body,
      }),
    remove: (id: string, confirmTitle: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${id}`, {
        method: 'DELETE',
        body: { confirmTitle },
      }),
    createNote: (id: string, body: CreateNoteInput) =>
      request<InvestigationNoteRecord>(`/api/v1/investigations/${id}/notes`, {
        method: 'POST',
        body,
      }),
    updateNote: (id: string, noteId: string, body: UpdateNoteInput) =>
      request<InvestigationNoteRecord>(`/api/v1/investigations/${id}/notes/${noteId}`, {
        method: 'PATCH',
        body,
      }),
    deleteNote: (id: string, noteId: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${id}/notes/${noteId}`, {
        method: 'DELETE',
      }),
  },

  evidence: {
    list: (query?: {
      investigationId?: string;
      search?: string;
      evidenceType?: string;
      processingStatus?: string;
      tag?: string;
      sortBy?: string;
      sortOrder?: string;
      page?: number;
      pageSize?: number;
    }) => request<PaginatedResult<EvidenceSummary>>('/api/v1/evidence', { query }),

    upload: async (
      investigationId: string,
      file: File,
      meta: {
        title?: string;
        evidenceType?: string;
        description?: string;
        source?: string;
        notes?: string;
        clientSha256?: string;
        tags?: string[];
        provenance?: Record<string, unknown>;
      },
    ): Promise<EvidenceDetail> => {
      const form = new FormData();
      if (meta.title) form.append('title', meta.title);
      if (meta.evidenceType) form.append('evidenceType', meta.evidenceType);
      if (meta.description) form.append('description', meta.description);
      if (meta.source) form.append('source', meta.source);
      if (meta.notes) form.append('notes', meta.notes);
      if (meta.clientSha256) form.append('clientSha256', meta.clientSha256);
      if (meta.tags && meta.tags.length > 0) form.append('tags', JSON.stringify(meta.tags));
      if (meta.provenance && Object.keys(meta.provenance).length > 0) {
        form.append('provenance', JSON.stringify(meta.provenance));
      }
      form.append('file', file, file.name);

      const headers: Record<string, string> = {};
      if (activeCsrfToken) {
        headers['X-CSRF-Token'] = activeCsrfToken;
      }

      const response = await send(`/api/v1/investigations/${investigationId}/evidence/upload`, {
        method: 'POST',
        headers,
        body: form,
      });
      const added = await readResponse<EvidenceDetail>(response, 'The upload failed');
      announceChange();
      return added;
    },

    createManual: (investigationId: string, body: CreateManualEvidenceInput) =>
      request<EvidenceDetail>(`/api/v1/investigations/${investigationId}/evidence/manual`, {
        method: 'POST',
        body,
      }),

    get: (investigationId: string, evidenceId: string) =>
      request<EvidenceDetail>(`/api/v1/investigations/${investigationId}/evidence/${evidenceId}`),

    update: (investigationId: string, evidenceId: string, body: UpdateEvidenceInput) =>
      request<EvidenceDetail>(`/api/v1/investigations/${investigationId}/evidence/${evidenceId}`, {
        method: 'PATCH',
        body,
      }),

    verify: (investigationId: string, evidenceId: string) =>
      request<EvidenceIntegrityCheckResult>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/verify`,
        { method: 'POST' },
      ),

    reprocess: (investigationId: string, evidenceId: string) =>
      request<EvidenceDetail>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/reprocess`,
        { method: 'POST' },
      ),

    remove: (investigationId: string, evidenceId: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${investigationId}/evidence/${evidenceId}`, {
        method: 'DELETE',
      }),

    fileUrl: (investigationId: string, evidenceId: string, inline = false) =>
      `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/file${inline ? '?disposition=inline' : ''}`,

    listLinkTargets: (investigationId: string) =>
      request<{ entities: LinkedEntityRef[]; events: LinkedEventRef[] }>(
        `/api/v1/investigations/${investigationId}/link-targets`,
      ),

    linkEntity: (investigationId: string, evidenceId: string, body: LinkEvidenceEntityInput) =>
      request<EvidenceDetail>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/entities`,
        { method: 'POST', body },
      ),

    unlinkEntity: (investigationId: string, evidenceId: string, entityId: string) =>
      request<EvidenceDetail>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/entities/${entityId}`,
        { method: 'DELETE' },
      ),

    linkEvent: (investigationId: string, evidenceId: string, body: LinkEvidenceEventInput) =>
      request<EvidenceDetail>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/events`,
        { method: 'POST', body },
      ),

    unlinkEvent: (investigationId: string, evidenceId: string, eventId: string) =>
      request<EvidenceDetail>(
        `/api/v1/investigations/${investigationId}/evidence/${evidenceId}/events/${eventId}`,
        { method: 'DELETE' },
      ),
  },

  entities: {
    list: (query?: {
      investigationId?: string;
      search?: string;
      entityType?: string;
      confidence?: string;
      tag?: string;
      sortBy?: string;
      sortOrder?: string;
      page?: number;
      pageSize?: number;
    }) => request<PaginatedResult<EntitySummary>>('/api/v1/entities', { query }),

    create: (investigationId: string, body: CreateEntityInput) =>
      request<EntityDetail>(`/api/v1/investigations/${investigationId}/entities`, {
        method: 'POST',
        body,
      }),

    get: (investigationId: string, entityId: string) =>
      request<EntityDetail>(`/api/v1/investigations/${investigationId}/entities/${entityId}`),

    update: (investigationId: string, entityId: string, body: UpdateEntityInput) =>
      request<EntityDetail>(`/api/v1/investigations/${investigationId}/entities/${entityId}`, {
        method: 'PATCH',
        body,
      }),

    remove: (investigationId: string, entityId: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${investigationId}/entities/${entityId}`, {
        method: 'DELETE',
      }),
  },

  graph: {
    get: (investigationId: string) =>
      request<InvestigationGraphPayload>(`/api/v1/investigations/${investigationId}/graph`),

    saveLayout: (investigationId: string, body: SaveGraphLayoutInput) =>
      request<{ updatedCount: number }>(`/api/v1/investigations/${investigationId}/graph/layout`, {
        method: 'PUT',
        body,
      }),

    createRelationship: (investigationId: string, body: CreateRelationshipInput) =>
      request<RelationshipRecord>(`/api/v1/investigations/${investigationId}/relationships`, {
        method: 'POST',
        body,
      }),

    updateRelationship: (
      investigationId: string,
      relationshipId: string,
      body: UpdateRelationshipInput,
    ) =>
      request<RelationshipRecord>(
        `/api/v1/investigations/${investigationId}/relationships/${relationshipId}`,
        { method: 'PATCH', body },
      ),

    deleteRelationship: (investigationId: string, relationshipId: string) =>
      request<{ ok: true }>(
        `/api/v1/investigations/${investigationId}/relationships/${relationshipId}`,
        { method: 'DELETE' },
      ),
  },

  timeline: {
    get: (investigationId: string) =>
      request<InvestigationTimelinePayload>(`/api/v1/investigations/${investigationId}/timeline`),

    listEvents: (query?: {
      investigationId?: string;
      search?: string;
      category?: string;
      precision?: string;
      entityId?: string;
      evidenceId?: string;
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    }) => request<PaginatedResult<TimelineEventRecord>>('/api/v1/events', { query }),

    createEvent: (investigationId: string, body: CreateTimelineEventInput) =>
      request<TimelineEventDetail>(`/api/v1/investigations/${investigationId}/events`, {
        method: 'POST',
        body,
      }),

    getEvent: (investigationId: string, eventId: string) =>
      request<TimelineEventDetail>(`/api/v1/investigations/${investigationId}/events/${eventId}`),

    updateEvent: (investigationId: string, eventId: string, body: UpdateTimelineEventInput) =>
      request<TimelineEventDetail>(`/api/v1/investigations/${investigationId}/events/${eventId}`, {
        method: 'PATCH',
        body,
      }),

    deleteEvent: (investigationId: string, eventId: string) =>
      request<{ ok: true }>(`/api/v1/investigations/${investigationId}/events/${eventId}`, {
        method: 'DELETE',
      }),
  },
};
