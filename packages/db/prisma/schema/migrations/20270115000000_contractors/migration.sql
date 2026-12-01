-- AlterTable
ALTER TABLE "work_order" ADD COLUMN     "contractor_id" UUID;

-- AlterTable
ALTER TABLE "work_order_contractor" ADD COLUMN     "contractor_id" UUID;

-- CreateTable
CREATE TABLE "contractor" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'onboarding',
    "suspended_reason" TEXT,
    "suspended_at" TIMESTAMPTZ(3),
    "approved_at" TIMESTAMPTZ(3),
    "trades" TEXT[],
    "coverage" TEXT[],
    "contact_name" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "address" TEXT,
    "company_number" TEXT,
    "vat_number" TEXT,
    "rate_day_minor" INTEGER,
    "rate_out_of_hours_minor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "payment_terms_days" INTEGER,
    "preferred" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contractor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contractor_banking" (
    "tenant_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "details_cipher" TEXT NOT NULL,
    "account_last4" TEXT NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contractor_banking_pkey" PRIMARY KEY ("tenant_id","contractor_id")
);

-- CreateTable
CREATE TABLE "contractor_user" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contractor_user_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contractor_tenant_id_status_idx" ON "contractor"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_tenant_id_id_key" ON "contractor"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_tenant_id_number_key" ON "contractor"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "contractor_user_tenant_id_contractor_id_idx" ON "contractor_user"("tenant_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_user_tenant_id_id_key" ON "contractor_user"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_user_tenant_id_membership_id_key" ON "contractor_user"("tenant_id", "membership_id");

-- CreateIndex
CREATE INDEX "work_order_tenant_id_contractor_id_created_at_idx" ON "work_order"("tenant_id", "contractor_id", "created_at");

-- AddForeignKey
ALTER TABLE "contractor" ADD CONSTRAINT "contractor_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_banking" ADD CONSTRAINT "contractor_banking_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_banking" ADD CONSTRAINT "contractor_banking_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_user" ADD CONSTRAINT "contractor_user_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_user" ADD CONSTRAINT "contractor_user_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_user" ADD CONSTRAINT "contractor_user_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "membership"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_contractor" ADD CONSTRAINT "work_order_contractor_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- What the database refuses, whatever the API sends.
ALTER TABLE "contractor"
  ADD CONSTRAINT contractor_status_valid CHECK (status IN ('onboarding', 'approved', 'suspended', 'inactive')),
  ADD CONSTRAINT contractor_suspension_valid CHECK (
    (status = 'suspended') = (suspended_reason IS NOT NULL)
    AND (suspended_reason IS NULL OR suspended_reason IN ('insurance', 'accreditation', 'manual'))
  ),
  ADD CONSTRAINT contractor_name_valid CHECK (length(name) BETWEEN 1 AND 160),
  ADD CONSTRAINT contractor_rates_valid CHECK (
    (rate_day_minor IS NULL OR rate_day_minor BETWEEN 0 AND 100000000)
    AND (rate_out_of_hours_minor IS NULL OR rate_out_of_hours_minor BETWEEN 0 AND 100000000)
  ),
  ADD CONSTRAINT contractor_terms_valid CHECK (payment_terms_days IS NULL OR payment_terms_days BETWEEN 0 AND 365),
  ADD CONSTRAINT contractor_currency_valid CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT contractor_lists_valid CHECK (cardinality(trades) <= 20 AND cardinality(coverage) <= 30);

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contractor" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contractor_read ON "contractor" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_insert ON "contractor" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_update ON "contractor" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_delete ON "contractor" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contractor_banking" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contractor_banking_read ON "contractor_banking" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_banking_insert ON "contractor_banking" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_banking_update ON "contractor_banking" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_banking_delete ON "contractor_banking" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contractor_user" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contractor_user_read ON "contractor_user" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_user_insert ON "contractor_user" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_user_update ON "contractor_user" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_user_delete ON "contractor_user" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'contractors.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'finance', 'auditor', 'executive')
  AND NOT 'contractors.read' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'contractors.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager')
  AND NOT 'contractors.manage' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'contractors.banking'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'finance')
  AND NOT 'contractors.banking' = ANY(permissions);
