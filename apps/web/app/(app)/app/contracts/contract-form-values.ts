import type { ContractContact, ContractKind, ContractStatus } from '@fmstead/shared';
import { currencyDigits, minorToMoney } from '@/lib/money';

// Kept apart from the form itself, which is a client component: a server page can only use what a client file
// renders, not its values or functions.

export interface ContractFormValues {
  name: string;
  kind: ContractKind;
  counterparty: string;
  reference: string;
  status: ContractStatus;
  startsOn: string;
  endsOn: string;
  autoRenews: boolean;
  noticeDays: string;
  breakOn: string;
  annualValue: string;
  currency: string;
  scope: string;
  ownerId: string;
  escalation: ContractContact[];
}

export const BLANK_CONTRACT: ContractFormValues = {
  name: '',
  kind: 'client',
  counterparty: '',
  reference: '',
  status: 'draft',
  startsOn: '',
  endsOn: '',
  autoRenews: false,
  noticeDays: '90',
  breakOn: '',
  annualValue: '',
  currency: 'GBP',
  scope: '',
  ownerId: '',
  escalation: [],
};

/** The form's starting values from a saved contract. */
export const formValues = (contract: {
  name: string;
  kind: ContractKind;
  counterparty: string;
  reference: string | null;
  status: ContractStatus;
  startsOn: string;
  endsOn: string | null;
  autoRenews: boolean;
  noticeDays: number;
  breakOn: string | null;
  annualValueMinor: number | null;
  currency: string;
  scope: string | null;
  ownerId: string | null;
  escalation: ContractContact[];
}): ContractFormValues => ({
  name: contract.name,
  kind: contract.kind,
  counterparty: contract.counterparty,
  reference: contract.reference ?? '',
  status: contract.status,
  startsOn: contract.startsOn,
  endsOn: contract.endsOn ?? '',
  autoRenews: contract.autoRenews,
  noticeDays: String(contract.noticeDays),
  breakOn: contract.breakOn ?? '',
  annualValue:
    contract.annualValueMinor === null
      ? ''
      : minorToMoney(contract.annualValueMinor, currencyDigits(contract.currency)),
  currency: contract.currency,
  scope: contract.scope ?? '',
  ownerId: contract.ownerId ?? '',
  escalation: contract.escalation,
});
