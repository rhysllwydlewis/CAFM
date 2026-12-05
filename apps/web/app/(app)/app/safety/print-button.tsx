'use client';

import { Button } from '@fmstead/ui';

export function PrintButton() {
  return <Button onClick={() => window.print()}>Print permit</Button>;
}
