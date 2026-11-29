import type { OutboxStats } from '@pharmaplex/contracts';
import { AppQuery, Policy } from '../../../../../platform/cqrs/messages';

@Policy({ permission: 'diagnostics.outbox.read' })
export class GetOutboxStatsQuery extends AppQuery<OutboxStats> {}
