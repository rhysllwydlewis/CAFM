import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient as GeneratedClient, type Prisma } from '@prisma/client';

type Options = Omit<Prisma.PrismaClientOptions, 'adapter' | 'accelerateUrl'> & {
  /** The database to connect to. Defaults to `DATABASE_URL`. */
  datasourceUrl?: string;
};

/**
 * The database client. Prisma 7 connects through a driver adapter (here node-postgres), not a URL setting on the client,
 * so this builds the adapter and keeps the `new PrismaClient({ datasourceUrl })` form the rest of the code uses.
 * Which role connects is still decided by the URL: the API uses `cafm_app` (APP_DATABASE_URL) and migrations the owner.
 */
export class PrismaClient extends GeneratedClient {
  constructor(options: Options = {}) {
    const { datasourceUrl, ...rest } = options;
    const connectionString = datasourceUrl ?? process.env.DATABASE_URL;
    if (!connectionString) throw new Error('A database URL is required (datasourceUrl or DATABASE_URL).');
    super({ ...rest, adapter: new PrismaPg({ connectionString }) });
  }
}
