import { Module } from '@nestjs/common';
import { RecordPingHandler } from './application/commands/record-ping/record-ping.handler';
import { GetOutboxStatsHandler } from './application/queries/get-outbox-stats/get-outbox-stats.handler';
import { DiagnosticsController } from './http/controllers/diagnostics.controller';
import { OutboxStatsReadModel } from './infrastructure/read-models/outbox-stats.read-model';

/**
 * Diagnostics: the starter module. It follows the full module layout
 * (src/modules/README.md) with one command, one query, one aggregate and one
 * read model, and exercises the command pipeline and the outbox end to end.
 */
@Module({
  controllers: [DiagnosticsController],
  providers: [RecordPingHandler, GetOutboxStatsHandler, OutboxStatsReadModel],
})
export class DiagnosticsModule {}
