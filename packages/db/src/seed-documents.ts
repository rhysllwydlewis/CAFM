import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { addDays, localDate } from '@fmstead/shared';
import { seedId } from './ids';

/** A one-page PDF with a line of text, so the demo library has real files to open. */
function pdfOf(text: string): Buffer {
  const contents = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, '0');
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset + ' 00000 n \n';
  });
  const start = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

/**
 * The demo organisation's document library: three folders, three document types with their rules, and a handful of
 * documents with versions. One has run out and one is due for review soon, so the expiry views have something to show.
 */
export async function seedDocuments(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const manager = seedId(`membership:${slug}:manager`);
  const today = localDate(new Date(), 'Europe/London');
  const date = (value: string) => new Date(`${value}T00:00:00Z`);

  const folders = [
    ['compliance', 'Compliance certificates'],
    ['om', 'O&M manuals'],
    ['policies', 'Policies'],
  ] as const;
  for (const [key, name] of folders) {
    const id = seedId(`document-folder:${slug}:${key}`);
    await db.documentFolder.upsert({ where: { id }, create: { id, tenantId, name }, update: {} });
  }

  const types = [
    ['gas_safety', 'Gas safety certificate', true, false, ['reference', 'issuer']],
    ['om_manual', 'O&M manual', false, true, []],
    ['policy', 'Policy', false, true, ['reference']],
  ] as const;
  for (const [key, name, requireExpiry, requireReview, requiredFields] of types) {
    const id = seedId(`document-type:${slug}:${key}`);
    await db.documentType.upsert({
      where: { id },
      create: { id, tenantId, key, name, requireExpiry, requireReview, requiredFields: [...requiredFields] },
      update: {},
    });
  }

  const documents = [
    {
      key: 'cp12-cdf',
      title: 'Gas safety record, Cardiff HQ boiler house',
      folder: 'compliance',
      type: 'gas_safety',
      reference: 'CP12-2026-0418',
      issuer: 'Severn Gas Services Ltd',
      expiresOn: addDays(today, -12),
      versions: ['Gas safety record 2025', 'Gas safety record 2026'],
      link: 'CDF',
    },
    {
      key: 'boiler-om',
      title: 'Boiler plant O&M manual',
      folder: 'om',
      type: 'om_manual',
      reviewOn: addDays(today, 18),
      versions: ['Boiler plant operation and maintenance manual'],
      link: 'CDF',
    },
    {
      key: 'h-and-s-policy',
      title: 'Health and safety policy',
      folder: 'policies',
      type: 'policy',
      reference: 'POL-HS-01',
      reviewOn: addDays(today, 200),
      versions: ['Health and safety policy v1', 'Health and safety policy v2', 'Health and safety policy v3'],
    },
  ];

  for (const doc of documents) {
    const id = seedId(`document:${slug}:${doc.key}`);
    const data = {
      tenantId,
      title: doc.title,
      folderId: seedId(`document-folder:${slug}:${doc.folder}`),
      typeId: seedId(`document-type:${slug}:${doc.type}`),
      reference: doc.reference ?? null,
      issuer: doc.issuer ?? null,
      expiresOn: doc.expiresOn ? date(doc.expiresOn) : null,
      reviewOn: doc.reviewOn ? date(doc.reviewOn) : null,
      createdById: manager,
    };
    await db.document.upsert({ where: { id }, create: { id, ...data }, update: {} });
    for (const [index, text] of doc.versions.entries()) {
      const attachmentId = seedId(`document-file:${slug}:${doc.key}:${index + 1}`);
      if (await db.recordAttachment.findUnique({ where: { id: attachmentId } })) continue;
      const bytes = pdfOf(`FM Stead demo - ${text}`);
      await db.recordAttachment.create({
        data: {
          id: attachmentId,
          tenantId,
          documentId: id,
          filename: `${text}.pdf`,
          mediaType: 'application/pdf',
          byteLength: bytes.length,
          checksum: createHash('sha256').update(bytes).digest('hex'),
          storage: { create: { data: Uint8Array.from(bytes) } },
        },
      });
      await db.documentVersion.create({
        data: {
          id: seedId(`document-version:${slug}:${doc.key}:${index + 1}`),
          tenantId,
          documentId: id,
          number: index + 1,
          attachmentId,
          createdById: manager,
        },
      });
    }
    if (doc.link) {
      const recordId = seedId(`location:${slug}:${doc.link}`);
      await db.documentLink.upsert({
        where: {
          tenantId_documentId_recordType_recordId: { tenantId, documentId: id, recordType: 'location', recordId },
        },
        create: {
          id: seedId(`document-link:${slug}:${doc.key}:${doc.link}`),
          tenantId,
          documentId: id,
          recordType: 'location',
          recordId,
        },
        update: {},
      });
    }
  }
}
