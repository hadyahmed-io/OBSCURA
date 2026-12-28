import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Unlink } from 'lucide-react';
import type {
  EntityType,
  EvidenceDetail,
  LinkedEntityRef,
  LinkedEventRef,
} from '@obscura/shared';
import { Button, Field, Input, Select } from '@obscura/ui';
import { api } from '../../api/client.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { ENTITY_TYPE_OPTIONS, ENTITY_VISUALS } from '../graph/graph-palette.js';

const NEW = '';

function LinkedRow({
  to,
  title,
  meta,
  onUnlink,
}: {
  to: string;
  title: string;
  meta: string;
  onUnlink: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex items-center gap-3 border-t border-line py-2">
      <div className="min-w-0 flex-1">
        <Link to={to} dir="auto" className="text-sm font-medium text-accent hover:underline">
          {title}
        </Link>
        <p className="text-xs text-soft">{meta}</p>
      </div>
      <Button
        variant="ghost"
        size="xs"
        className="w-8 px-0"
        loading={busy}
        aria-label={`Remove link to ${title}`}
        title="Remove link"
        onClick={() => {
          setBusy(true);
          void onUnlink().finally(() => setBusy(false));
        }}
      >
        {!busy && <Unlink className="h-4 w-4" />}
      </Button>
    </li>
  );
}

/** The people, things and events this evidence is about. */
export function EvidenceLinks({
  detail,
  onUpdated,
}: {
  detail: EvidenceDetail;
  onUpdated: (next: EvidenceDetail) => void;
}) {
  const caseId = detail.investigationId;
  const [entities, setEntities] = useState<LinkedEntityRef[]>([]);
  const [events, setEvents] = useState<LinkedEventRef[]>([]);
  const [entityId, setEntityId] = useState(NEW);
  const [entityName, setEntityName] = useState('');
  const [entityType, setEntityType] = useState<EntityType>('person');
  const [eventId, setEventId] = useState(NEW);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [errors, setErrors] = useState<{ entity?: string; event?: string }>({});
  const [busy, setBusy] = useState<'entity' | 'event' | null>(null);

  useEffect(() => {
    let active = true;
    api.evidence.listLinkTargets(caseId).then(
      (targets) => {
        if (!active) return;
        setEntities(targets.entities);
        setEvents(targets.events);
      },
      (err) => active && notifyFailed('The list of people and events could not be loaded', err),
    );
    return () => {
      active = false;
    };
  }, [caseId, detail]);

  const freeEntities = entities.filter((e) => !detail.relatedEntities.some((l) => l.id === e.id));
  const freeEvents = events.filter((e) => !detail.relatedEvents.some((l) => l.id === e.id));

  const link = async (
    kind: 'entity' | 'event',
    work: () => Promise<EvidenceDetail>,
    done: () => void,
  ) => {
    setBusy(kind);
    setErrors({});
    try {
      onUpdated(await work());
      done();
      notifyDone('Link added');
    } catch (err) {
      setErrors({ [kind]: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const linkEntity = (e: FormEvent) => {
    e.preventDefault();
    const name = entityName.trim();
    if (!entityId && !name) return setErrors({ entity: 'Type a name, or choose from the list.' });
    void link(
      'entity',
      () =>
        api.evidence.linkEntity(
          caseId,
          detail.id,
          entityId ? { entityId } : { createEntity: { name, entityType, description: '' } },
        ),
      () => {
        setEntityId(NEW);
        setEntityName('');
      },
    );
  };

  const linkEvent = (e: FormEvent) => {
    e.preventDefault();
    const title = eventTitle.trim();
    if (!eventId && !title) {
      return setErrors({ event: 'Say what happened, or choose from the list.' });
    }
    void link(
      'event',
      () =>
        api.evidence.linkEvent(
          caseId,
          detail.id,
          eventId
            ? { eventId }
            : {
                createEvent: {
                  title,
                  category: 'general',
                  rawDateText: eventDate.trim() || undefined,
                  description: '',
                },
              },
        ),
      () => {
        setEventId(NEW);
        setEventTitle('');
        setEventDate('');
      },
    );
  };

  const unlink = async (work: () => Promise<EvidenceDetail>) => {
    try {
      onUpdated(await work());
      notifyDone('Link removed');
    } catch (err) {
      notifyFailed('The link was not removed', err);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-base font-semibold">People and things</h3>
        <ul className="mt-2">
          {detail.relatedEntities.map((ent) => (
            <LinkedRow
              key={ent.id}
              to={`/entities?investigationId=${caseId}&entityId=${ent.id}`}
              title={ent.name}
              meta={ENTITY_VISUALS[ent.entityType]?.label ?? ent.entityType}
              onUnlink={() => unlink(() => api.evidence.unlinkEntity(caseId, detail.id, ent.id))}
            />
          ))}
        </ul>
        <form noValidate onSubmit={linkEntity} className="mt-3 space-y-3 rounded-md bg-sunk p-4">
          {freeEntities.length > 0 && (
            <Field label="Link to" htmlFor="link-entity">
              <Select
                id="link-entity"
                aria-label="Person or thing to link"
                searchable
                value={entityId}
                options={[
                  { value: NEW, label: 'Someone or something new' },
                  ...freeEntities.map((e) => ({
                    value: e.id,
                    label: e.name,
                    hint: ENTITY_VISUALS[e.entityType]?.label,
                  })),
                ]}
                onChange={setEntityId}
              />
            </Field>
          )}
          {!entityId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="link-entity-name">
                <Input
                  id="link-entity-name"
                  value={entityName}
                  onChange={(e) => setEntityName(e.target.value)}
                />
              </Field>
              <Field label="Kind" htmlFor="link-entity-type">
                <Select
                  id="link-entity-type"
                  aria-label="Kind"
                  value={entityType}
                  options={ENTITY_TYPE_OPTIONS}
                  onChange={(val) => setEntityType(val as EntityType)}
                />
              </Field>
            </div>
          )}
          {errors.entity && (
            <p role="alert" className="text-xs font-medium text-bad">
              {errors.entity}
            </p>
          )}
          <Button type="submit" size="sm" loading={busy === 'entity'}>
            Add link
          </Button>
        </form>
      </section>

      <section>
        <h3 className="text-base font-semibold">Events</h3>
        <ul className="mt-2">
          {detail.relatedEvents.map((evt) => (
            <LinkedRow
              key={evt.id}
              to={`/timeline?investigationId=${caseId}&eventId=${evt.id}`}
              title={evt.title}
              meta={evt.rawDateText ?? evt.startTimestamp ?? 'No date'}
              onUnlink={() => unlink(() => api.evidence.unlinkEvent(caseId, detail.id, evt.id))}
            />
          ))}
        </ul>
        <form noValidate onSubmit={linkEvent} className="mt-3 space-y-3 rounded-md bg-sunk p-4">
          {freeEvents.length > 0 && (
            <Field label="Link to" htmlFor="link-event">
              <Select
                id="link-event"
                aria-label="Event to link"
                searchable
                value={eventId}
                options={[
                  { value: NEW, label: 'A new event' },
                  ...freeEvents.map((e) => ({ value: e.id, label: e.title })),
                ]}
                onChange={setEventId}
              />
            </Field>
          )}
          {!eventId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="What happened" htmlFor="link-event-title">
                <Input
                  id="link-event-title"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                />
              </Field>
              <Field label="When" htmlFor="link-event-date">
                <Input
                  id="link-event-date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  placeholder="2026-12-18 08:10 UTC"
                />
              </Field>
            </div>
          )}
          {errors.event && (
            <p role="alert" className="text-xs font-medium text-bad">
              {errors.event}
            </p>
          )}
          <Button type="submit" size="sm" loading={busy === 'event'}>
            Add link
          </Button>
        </form>
      </section>
    </div>
  );
}
