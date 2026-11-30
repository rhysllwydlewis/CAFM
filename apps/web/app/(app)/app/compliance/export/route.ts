import { can, COMPLIANCE_RESULT_LABELS, COMPLIANCE_STATUS_LABELS, feature } from '@fmstead/shared';
import { complianceRequirements } from '@/lib/compliance';
import { currentUser } from '@/lib/session';

/** A cell that cannot run as a formula when opened in a spreadsheet. */
const cell = (value: string | number | null | undefined) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};

/** The register with each requirement's newest certificate, as a CSV evidence pack. */
export async function GET() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.read')) {
    return new Response('Not found', { status: 404 });
  }
  const rows = await complianceRequirements();
  const head = [
    'Check',
    'Place',
    'Asset',
    'Status',
    'Next due',
    'Contractor',
    'Latest certificate',
    'Issued on',
    'Expires on',
    'Result',
    'Issued by',
    'Evidence files kept',
    'Open remedial actions',
    'Not applicable because',
  ];
  const lines = rows.map((item) => {
    const cert = item.latestCertificate;
    return [
      item.type.name,
      item.location.name,
      item.asset ? `${item.asset.number} ${item.asset.name}` : '',
      COMPLIANCE_STATUS_LABELS[item.status],
      item.dueOn,
      item.contractorName,
      cert?.reference,
      cert?.issuedOn,
      cert?.expiresOn,
      cert?.result ? COMPLIANCE_RESULT_LABELS[cert.result] : '',
      cert?.issuedBy,
      cert?.fileCount,
      item.openRemedials,
      item.notApplicableWhy,
    ]
      .map(cell)
      .join(',');
  });
  // The API returns at most 1000 requirements. Say so in the file rather than hand over a pack that looks complete.
  if (rows.length >= 1000)
    lines.push(cell('The register was cut at 1000 requirements, so the rest are not in this file.'));
  return new Response([head.map(cell).join(','), ...lines].join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="compliance-evidence.csv"',
      'cache-control': 'no-store',
    },
  });
}
