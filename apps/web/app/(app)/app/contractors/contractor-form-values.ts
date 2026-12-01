import type { ContractorDetail } from '@fmstead/shared';
import { currencyDigits, minorToMoney } from '@/lib/money';

// Kept apart from the form itself, which is a client component: a server page can only use what a client file
// renders, not its values or functions.

export interface ContractorFormValues {
  name: string;
  trades: string;
  coverage: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  companyNumber: string;
  vatNumber: string;
  rateDay: string;
  rateOutOfHours: string;
  currency: string;
  paymentTermsDays: string;
  preferred: boolean;
  requiredDocuments: string[];
  notes: string;
}

export const BLANK_CONTRACTOR: ContractorFormValues = {
  name: '',
  trades: '',
  coverage: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  address: '',
  companyNumber: '',
  vatNumber: '',
  rateDay: '',
  rateOutOfHours: '',
  currency: 'GBP',
  paymentTermsDays: '30',
  preferred: false,
  requiredDocuments: ['public_liability', 'employers_liability'],
  notes: '',
};

/** The form's starting values from a saved contractor. */
export const formValues = (contractor: ContractorDetail): ContractorFormValues => {
  const digits = currencyDigits(contractor.currency);
  const money = (minor: number | null) => (minor === null ? '' : minorToMoney(minor, digits));
  return {
    name: contractor.name,
    trades: contractor.trades.join(', '),
    coverage: contractor.coverage.join(', '),
    contactName: contractor.contactName ?? '',
    contactEmail: contractor.contactEmail ?? '',
    contactPhone: contractor.contactPhone ?? '',
    address: contractor.address ?? '',
    companyNumber: contractor.companyNumber ?? '',
    vatNumber: contractor.vatNumber ?? '',
    rateDay: money(contractor.rateDayMinor),
    rateOutOfHours: money(contractor.rateOutOfHoursMinor),
    currency: contractor.currency,
    paymentTermsDays: contractor.paymentTermsDays === null ? '' : String(contractor.paymentTermsDays),
    preferred: contractor.preferred,
    requiredDocuments: contractor.requiredDocuments,
    notes: contractor.notes ?? '',
  };
};
