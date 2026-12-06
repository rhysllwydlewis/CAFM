import type { PrismaClient } from '@prisma/client';
import { seedId } from './ids';

/** One example automation rule for the demo organisation. It is switched off, so nothing runs until it is chosen. */
export async function seedAutomation(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const id = seedId(`automation-rule:${slug}:urgent-note`);
  await db.automationRule.upsert({
    where: { id },
    create: {
      id,
      tenantId,
      name: 'Note urgent jobs',
      entityType: 'work_order',
      trigger: 'created',
      match: 'all',
      conditions: [{ field: 'priority', operator: 'less_than', value: 3 }],
      actions: [{ type: 'add_note', text: 'Urgent job logged. Check the site is safe before attending.' }],
      enabled: false,
    },
    update: {},
  });
}
