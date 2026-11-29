import type { PingRecorded } from '@pharmaplex/contracts';
import { AppCommand, Policy } from '../../../../../platform/cqrs/messages';

@Policy({ permission: 'diagnostics.ping.create' })
export class RecordPingCommand extends AppCommand<PingRecorded> {
  constructor(readonly note: string | null) {
    super();
  }
}
