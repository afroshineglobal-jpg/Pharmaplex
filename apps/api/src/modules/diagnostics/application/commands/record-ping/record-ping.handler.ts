import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { PingRecorded } from '@pharmaplex/contracts';
import { Outbox } from '../../../../../platform/events/outbox';
import { uuidv7 } from '../../../../../platform/ids';
import { Ping } from '../../../domain/ping';
import { RecordPingCommand } from './record-ping.command';

/**
 * Runs inside the tenant transaction the pipeline opened. A ping has no table
 * of its own: its only effect is its event in the outbox.
 */
@CommandHandler(RecordPingCommand)
export class RecordPingHandler implements ICommandHandler<RecordPingCommand, PingRecorded> {
  constructor(private readonly outbox: Outbox) {}

  async execute(command: RecordPingCommand): Promise<PingRecorded> {
    const ping = Ping.create(uuidv7(), command.note);
    const [eventId] = await this.outbox.add(ping.pullEvents());
    return { pingId: ping.id, eventId: eventId! };
  }
}
