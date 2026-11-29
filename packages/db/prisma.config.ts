import { defineConfig } from 'prisma/config';

// The connection URL for migrations and the schema diff. The running apps connect through a driver adapter
// (see src/client.ts), and `prisma generate` needs no database.
export default defineConfig({
  schema: 'prisma/schema',
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
