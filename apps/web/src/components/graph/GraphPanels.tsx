import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Link2, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react';
import type { GraphAnalyticsSummary } from '@obscura/core';
import { formatCategoryLabel, type EntitySummary, type RelationshipRecord } from '@obscura/shared';
import { Badge, Button, Panel, type BadgeTone } from '@obscura/ui';
import { ASSESSMENT_LABELS, CONFIDENCE_LABELS, RELATION_LABELS } from '../../lib/labels.js';
import { plural } from '../../lib/presenters.js';
import { Facts } from '../RecordList.js';
import { ENTITY_VISUALS } from './graph-palette.js';

function SidePanel({
  title,
  meta,
  onClose,
  children,
}: {
  title: string;
  meta?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="text-base font-bold break-words">
            {title}
          </h2>
          {meta && <p className="text-xs text-soft">{meta}</p>}
        </div>
        <Button
          variant="ghost"
          size="xs"
          className="-mt-1 -mr-1 w-8 px-0"
          aria-label="Close"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="mt-4 space-y-5">{children}</div>
    </Panel>
  );
}

export function NodePanel({
  node,
  edges,
  pinned,
  canConnect,
  onClose,
  onTogglePin,
  onNeighbours,
  onConnect,
  onEdit,
  onDelete,
  onSelectEdge,
}: {
  node: EntitySummary;
  edges: RelationshipRecord[];
  pinned: boolean;
  canConnect: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  onNeighbours: (steps: 1 | 2) => void;
  onConnect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSelectEdge: (id: string) => void;
}) {
  const own = edges.filter((e) => e.sourceEntityId === node.id || e.targetEntityId === node.id);
  return (
    <SidePanel
      title={node.name}
      meta={[
        ENTITY_VISUALS[node.entityType]?.label,
        node.aliases.length > 0 && `also ${node.aliases.join(', ')}`,
      ]
        .filter(Boolean)
        .join(', ')}
      onClose={onClose}
    >
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="xs"
          leftIcon={<Link2 className="h-3.5 w-3.5" />}
          disabled={!canConnect}
          onClick={onConnect}
        >
          Connect
        </Button>
        <Button size="xs" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>
          Edit
        </Button>
        <Button
          size="xs"
          leftIcon={pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          onClick={onTogglePin}
        >
          {pinned ? 'Let go' : 'Hold in place'}
        </Button>
        <Button
          size="xs"
          variant="danger"
          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
      {node.description && (
        <p dir="auto" className="text-sm whitespace-pre-wrap">
          {node.description}
        </p>
      )}
      <Facts
        rows={[
          ['How sure', CONFIDENCE_LABELS[node.confidence]],
          ...Object.entries(node.attributes ?? {}).map(
            ([key, value]) => [formatCategoryLabel(key), String(value ?? '')] as [string, string],
          ),
        ]}
      />
      <section>
        <h3 className="text-sm font-semibold">{plural(own.length, 'connection')}</h3>
        <ul className="mt-1.5 max-h-72 overflow-y-auto">
          {own.map((e) => (
            <li key={e.id} className="border-t border-line">
              <button
                type="button"
                dir="auto"
                onClick={() => onSelectEdge(e.id)}
                className="w-full py-2 text-left text-sm hover:text-accent"
              >
                {e.sourceEntityId === node.id ? (
                  <>
                    <span className="text-soft">{RELATION_LABELS[e.relationshipType]}</span>{' '}
                    {e.targetEntityName}
                  </>
                ) : (
                  <>
                    {e.sourceEntityName}{' '}
                    <span className="text-soft">{RELATION_LABELS[e.relationshipType]} this</span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
        {own.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="xs" onClick={() => onNeighbours(1)}>
              Light up neighbours
            </Button>
            <Button size="xs" onClick={() => onNeighbours(2)}>
              And their neighbours
            </Button>
          </div>
        )}
      </section>
      <Link
        to={`/entities?investigationId=${node.investigationId}&entityId=${node.id}`}
        className="inline-block text-sm font-medium text-accent hover:underline"
      >
        Open full record
      </Link>
    </SidePanel>
  );
}

const ASSESSMENT_TONES: Record<RelationshipRecord['assessmentStatus'], BadgeTone> = {
  confirmed: 'success',
  corroborated: 'success',
  disputed: 'danger',
  unverified: 'warning',
};

export function EdgePanel({
  edge,
  onClose,
  onEdit,
  onDelete,
}: {
  edge: RelationshipRecord;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <SidePanel
      title={`${edge.sourceEntityName} ${RELATION_LABELS[edge.relationshipType]} ${edge.targetEntityName}`}
      onClose={onClose}
    >
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={ASSESSMENT_TONES[edge.assessmentStatus]}>
          {ASSESSMENT_LABELS[edge.assessmentStatus]}
        </Badge>
        {edge.confidence !== 'unassessed' && (
          <Badge>{CONFIDENCE_LABELS[edge.confidence]} certainty</Badge>
        )}
      </div>
      {edge.description && (
        <p dir="auto" className="text-sm whitespace-pre-wrap">
          {edge.description}
        </p>
      )}
      {edge.notes && (
        <section>
          <h3 className="text-sm font-semibold">Your notes</h3>
          <p dir="auto" className="mt-1 text-sm whitespace-pre-wrap">
            {edge.notes}
          </p>
        </section>
      )}
      <section>
        <h3 className="text-sm font-semibold">Evidence</h3>
        {edge.supportingEvidence.length === 0 ? (
          <p className="mt-1 text-sm text-soft">Nothing backs this connection yet.</p>
        ) : (
          <ul className="mt-1.5">
            {edge.supportingEvidence.map((ev) => (
              <li key={ev.id} className="border-t border-line py-2 text-sm">
                <Link
                  to={`/evidence?investigationId=${edge.investigationId}&evidenceId=${ev.id}`}
                  dir="auto"
                  className="font-medium text-accent hover:underline"
                >
                  {ev.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex gap-1.5">
        <Button size="xs" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>
          Edit
        </Button>
        <Button
          size="xs"
          variant="danger"
          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
    </SidePanel>
  );
}

function Ranking({
  title,
  description,
  entries,
  nameOf,
  onSelect,
}: {
  title: string;
  description?: string;
  entries: Array<{ id: string; value: string }>;
  nameOf: (id: string) => string;
  onSelect: (id: string) => void;
}) {
  return (
    <section>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="text-xs text-soft">{description}</p>}
      <ol className="mt-1.5">
        {entries.map((entry) => (
          <li key={entry.id} className="border-t border-line">
            <button
              type="button"
              onClick={() => onSelect(entry.id)}
              className="flex w-full justify-between gap-3 py-2 text-left text-sm hover:text-accent"
            >
              <span dir="auto">{nameOf(entry.id)}</span>
              <span className="tabular-nums text-soft">{entry.value}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function InsightsPanel({
  analytics,
  failed,
  nameOf,
  onClose,
  onSelect,
  onLoop,
}: {
  analytics: GraphAnalyticsSummary | null;
  failed: boolean;
  nameOf: (id: string) => string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onLoop: (loop: GraphAnalyticsSummary['cycles'][number]) => void;
}) {
  const between = analytics?.betweennessCentrality;
  return (
    <SidePanel title="Patterns" onClose={onClose}>
      {!analytics ? (
        <p role="status" className="text-sm text-soft">
          {failed ? 'The patterns could not be worked out. Try Tidy up.' : 'Working them out'}
        </p>
      ) : (
        <>
          <Facts
            rows={[
              ['Separate groups', String(analytics.componentCount)],
              ['Loops', String(analytics.cycles.length)],
              [
                'Connected',
                `${(analytics.density * 100).toFixed(0)}% of all possible connections`,
              ],
            ]}
          />
          <Ranking
            title="Most connections"
            entries={analytics.degreeCentrality
              .filter((e) => e.totalDegree > 0)
              .slice(0, 5)
              .map((e) => ({ id: e.nodeId, value: String(e.totalDegree) }))}
            nameOf={nameOf}
            onSelect={onSelect}
          />
          {between?.computed ? (
            <Ranking
              title="In between the others"
              description="Many shortest routes between other people pass through these."
              entries={between.entries
                .filter((e) => e.score > 0)
                .slice(0, 5)
                .map((e) => ({ id: e.nodeId, value: `${(e.normalized * 100).toFixed(0)}%` }))}
              nameOf={nameOf}
              onSelect={onSelect}
            />
          ) : (
            between?.skippedReason && (
              <p className="text-xs text-soft">{between.skippedReason}</p>
            )
          )}
          {analytics.cycles.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold">Loops</h3>
              <p className="text-xs text-soft">Following the arrows leads back to the start.</p>
              <ul className="mt-1.5">
                {analytics.cycles.slice(0, 5).map((loop) => (
                  <li key={loop.edgeIds.join()} className="border-t border-line">
                    <button
                      type="button"
                      dir="auto"
                      onClick={() => onLoop(loop)}
                      className="w-full py-2 text-left text-sm hover:text-accent"
                    >
                      {loop.nodeIds.map(nameOf).join(' to ')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </SidePanel>
  );
}
