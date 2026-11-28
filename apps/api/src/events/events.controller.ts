import { Controller, Get, Req, Res } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { EventsService } from './events.service';

/** The parts of Fastify's request and reply used here. */
interface RawRequest { raw: IncomingMessage }
interface RawReply { raw: ServerResponse; hijack(): void }

/**
 * Server-sent events: GET /api/events keeps a connection open and writes one
 * line per change for the signed-in tenant. A comment line every 25 seconds
 * keeps proxies from closing it.
 */
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  stream(@Auth() auth: AuthContext, @Req() req: RawRequest, @Res() reply: RawReply) {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // nginx: pass each event through at once instead of buffering
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    const unsubscribe = this.events.subscribe(auth.tenantId, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  }
}
