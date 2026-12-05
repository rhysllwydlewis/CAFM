import type { PrismaClient } from '@prisma/client';
import { seedId } from './ids';

/**
 * The demo organisation's requests for quotes: one open, with Sparks Electrical's quote in and Severn Gas still to
 * answer, and one already awarded after two quotes, so the list and the comparison have something to show. Times are
 * relative to the seed run.
 */
export async function seedRfq(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const manager = seedId(`membership:${slug}:manager`);
  const company = (key: string) => seedId(`contractor:${slug}:${key}`);
  const now = new Date();
  const daysFrom = (days: number) => new Date(now.getTime() + days * 86_400_000);

  const requests = [
    {
      key: 'lighting',
      number: 'RFQ-0001',
      title: 'Replace corridor lighting with LED',
      scope: 'Supply and fit LED panels in the first floor corridors of the Cardiff office. Out of hours working.',
      status: 'open',
      closesAt: daysFrom(7),
      invited: ['sparks', 'aquasure'],
      quotes: [
        {
          company: 'sparks',
          leadTimeDays: 14,
          warrantyMonths: 24,
          note: 'Out of hours, two evenings.',
          lines: [
            { description: 'LED panel 600 x 600', quantity: 24, unitMinor: 6500 },
            { description: 'Electrician, per hour', quantity: 16, unitMinor: 4800 },
          ],
        },
      ],
    },
    {
      key: 'boiler',
      number: 'RFQ-0002',
      title: 'Replace the plant room boiler',
      scope: 'Supply and fit a replacement gas boiler in plant room B1, and commission it.',
      status: 'awarded',
      closesAt: daysFrom(-5),
      invited: ['severn-gas', 'sparks'],
      awarded: 'severn-gas',
      quotes: [
        {
          company: 'severn-gas',
          leadTimeDays: 10,
          warrantyMonths: 24,
          note: null,
          lines: [
            { description: 'Boiler, 150 kW', quantity: 1, unitMinor: 1_850_000 },
            { description: 'Fitting and commissioning, per hour', quantity: 24, unitMinor: 5500 },
          ],
        },
        {
          company: 'sparks',
          leadTimeDays: 21,
          warrantyMonths: 12,
          note: null,
          lines: [
            { description: 'Boiler, 150 kW', quantity: 1, unitMinor: 1_900_000 },
            { description: 'Fitting and commissioning, per hour', quantity: 30, unitMinor: 5500 },
          ],
        },
      ],
    },
  ];

  for (const request of requests) {
    const id = seedId(`rfq:${slug}:${request.key}`);
    const awardedQuoteId = request.awarded ? seedId(`rfq-quote:${slug}:${request.key}:${request.awarded}`) : null;
    const fields = {
      number: request.number,
      title: request.title,
      scope: request.scope,
      status: request.status,
      closesAt: request.closesAt,
      awardedQuoteId,
      awardedById: awardedQuoteId ? manager : null,
      awardedAt: awardedQuoteId ? daysFrom(-4) : null,
      awardNote: awardedQuoteId ? 'Best price and the faster start.' : null,
      createdById: manager,
    };
    await db.rfq.upsert({ where: { id }, update: fields, create: { id, tenantId, ...fields } });
    for (const key of request.invited) {
      const invitationId = seedId(`rfq-invitation:${slug}:${request.key}:${key}`);
      const quoted = request.quotes.some((quote) => quote.company === key);
      const data = { status: quoted ? 'quoted' : 'invited', respondedAt: quoted ? daysFrom(-1) : null };
      await db.rfqInvitation.upsert({
        where: { id: invitationId },
        update: data,
        create: { id: invitationId, tenantId, rfqId: id, contractorId: company(key), ...data },
      });
    }
    for (const quote of request.quotes) {
      const quoteId = seedId(`rfq-quote:${slug}:${request.key}:${quote.company}`);
      const { lines, company: key, ...rest } = quote;
      const data = {
        ...rest,
        status: awardedQuoteId ? (quoteId === awardedQuoteId ? 'awarded' : 'not_awarded') : 'submitted',
        totalMinor: lines.reduce((sum, line) => sum + line.quantity * line.unitMinor, 0),
        submittedAt: daysFrom(-1),
      };
      await db.rfqQuote.upsert({
        where: { id: quoteId },
        update: data,
        create: { id: quoteId, tenantId, rfqId: id, contractorId: company(key), ...data },
      });
      for (const [position, line] of lines.entries()) {
        const lineId = seedId(`rfq-quote-line:${slug}:${request.key}:${key}:${position}`);
        const lineData = { position, ...line, lineMinor: line.quantity * line.unitMinor };
        await db.rfqQuoteLine.upsert({
          where: { id: lineId },
          update: lineData,
          create: { id: lineId, tenantId, quoteId, ...lineData },
        });
      }
    }
  }

  // New requests people raise carry on from the seeded numbers.
  await db.$executeRaw`
    INSERT INTO number_sequence (id, tenant_id, key, format, next_value, updated_at)
    VALUES (gen_random_uuid(), ${tenantId}::uuid, 'rfq', 'RFQ-{0000}', 3, now())
    ON CONFLICT (tenant_id, key)
    DO UPDATE SET next_value = GREATEST(number_sequence.next_value, EXCLUDED.next_value)`;
}
