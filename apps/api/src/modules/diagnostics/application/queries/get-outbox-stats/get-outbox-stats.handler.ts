import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { OutboxStats } from '@pharmaplex/contracts';
import { OutboxStatsReadModel } from '../../../infrastructure/read-models/outbox-stats.read-model';
import { GetOutboxStatsQuery } from './get-outbox-stats.query';

@QueryHandler(GetOutboxStatsQuery)
export class GetOutboxStatsHandler implements IQueryHandler<GetOutboxStatsQuery, OutboxStats> {
  constructor(private readonly readModel: OutboxStatsReadModel) {}

  execute(): Promise<OutboxStats> {
    return this.readModel.forCurrentTenant();
  }
}
