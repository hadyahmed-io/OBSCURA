import {
  Box,
  Building2,
  CalendarClock,
  CreditCard,
  FileText,
  Lightbulb,
  MapPin,
  MessageSquare,
  Quote,
  Smartphone,
  Truck,
  User,
  type LucideIcon,
} from 'lucide-react';
import { ENTITY_LABELS, type EntityType } from '@obscura/shared';

export const ENTITY_VISUALS: Record<EntityType, { icon: LucideIcon; label: string }> = {
  person: { icon: User, label: ENTITY_LABELS.person },
  organization: { icon: Building2, label: ENTITY_LABELS.organization },
  location: { icon: MapPin, label: ENTITY_LABELS.location },
  event: { icon: CalendarClock, label: ENTITY_LABELS.event },
  document: { icon: FileText, label: ENTITY_LABELS.document },
  evidence_item: { icon: Box, label: ENTITY_LABELS.evidence_item },
  communication: { icon: MessageSquare, label: ENTITY_LABELS.communication },
  account: { icon: CreditCard, label: ENTITY_LABELS.account },
  vehicle: { icon: Truck, label: ENTITY_LABELS.vehicle },
  device: { icon: Smartphone, label: ENTITY_LABELS.device },
  claim: { icon: Quote, label: ENTITY_LABELS.claim },
  hypothesis: { icon: Lightbulb, label: ENTITY_LABELS.hypothesis },
};

export const ENTITY_TYPE_OPTIONS = (Object.keys(ENTITY_VISUALS) as EntityType[]).map((value) => ({
  value,
  label: ENTITY_VISUALS[value].label,
}));
