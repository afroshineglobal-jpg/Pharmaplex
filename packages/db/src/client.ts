import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

/** A Prisma client on the node-postgres driver adapter, the way the API and seeds connect. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

/** Driver adapter options for subclasses (the API's PrismaService extends PrismaClient). */
export const pgAdapter = (databaseUrl: string) => new PrismaPg({ connectionString: databaseUrl });
