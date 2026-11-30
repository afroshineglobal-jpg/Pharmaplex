import { Body, Get, Headers, HttpCode, Post, Res } from '@nestjs/common';
import { type OutboxStats, type PingRecorded, type RecordPing, recordPingSchema } from '@pharmaplex/contracts';
import type { FastifyReply } from 'fastify';
import { Commands, Queries } from '../../../../platform/cqrs/buses';
import { ApiController } from '../../../../platform/http/api-version';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { RecordPingCommand } from '../../application/commands/record-ping/record-ping.command';
import { GetOutboxStatsQuery } from '../../application/queries/get-outbox-stats/get-outbox-stats.query';

/**
 * Thin controller: validate, build the command or query, send it, return.
 * Permissions are checked by the pipeline from each message's @Policy().
 */
@ApiController('diagnostics')
export class DiagnosticsController {
  constructor(
    private readonly commands: Commands,
    private readonly queries: Queries,
  ) {}

  /** POST /api/v1/diagnostics/pings (Idempotency-Key required) */
  @Post('pings')
  @HttpCode(201)
  async recordPing(
    @Body(new ZodValidationPipe(recordPingSchema)) body: RecordPing,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<PingRecorded> {
    const command = new RecordPingCommand(body.note ?? null);
    command.idempotencyKey = idempotencyKey;
    const { result, replayed } = await this.commands.run(command);
    if (replayed) void reply.status(200).header('idempotency-replayed', 'true');
    return result;
  }

  /** GET /api/v1/diagnostics/outbox */
  @Get('outbox')
  outbox(): Promise<OutboxStats> {
    return this.queries.execute(new GetOutboxStatsQuery());
  }
}
