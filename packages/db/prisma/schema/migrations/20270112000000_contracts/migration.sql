-- AlterTable
ALTER TABLE "record_attachment" ADD COLUMN     "contract_id" UUID;

-- AlterTable
ALTER TABLE "service_request" ADD COLUMN     "contract_id" UUID;

-- AlterTable
ALTER TABLE "work_order" ADD COLUMN     "contract_id" UUID;

-- CreateTable
CREATE TABLE "contract" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "counterparty" TEXT NOT NULL,
    "reference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "auto_renews" BOOLEAN NOT NULL DEFAULT false,
    "notice_days" INTEGER NOT NULL DEFAULT 90,
    "break_on" DATE,
    "annual_value_minor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "scope" TEXT,
    "owner_id" UUID,
    "escalation" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_location" (
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,

    CONSTRAINT "contract_location_pkey" PRIMARY KEY ("tenant_id","contract_id","location_id")
);

-- CreateTable
CREATE TABLE "contract_sla" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "priority" INTEGER NOT NULL,
    "respond_minutes" INTEGER NOT NULL,
    "attend_minutes" INTEGER NOT NULL,
    "fix_minutes" INTEGER NOT NULL,
    "business_hours" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "contract_sla_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_date" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "on" DATE NOT NULL,
    "note" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_date_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_tenant_id_status_ends_on_idx" ON "contract"("tenant_id", "status", "ends_on");

-- CreateIndex
CREATE UNIQUE INDEX "contract_tenant_id_id_key" ON "contract"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_tenant_id_number_key" ON "contract"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "contract_location_tenant_id_location_id_idx" ON "contract_location"("tenant_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_sla_tenant_id_id_key" ON "contract_sla"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_sla_tenant_id_contract_id_priority_key" ON "contract_sla"("tenant_id", "contract_id", "priority");

-- CreateIndex
CREATE INDEX "contract_date_tenant_id_contract_id_on_idx" ON "contract_date"("tenant_id", "contract_id", "on");

-- CreateIndex
CREATE UNIQUE INDEX "contract_date_tenant_id_id_key" ON "contract_date"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "record_attachment_tenant_id_contract_id_created_at_idx" ON "record_attachment"("tenant_id", "contract_id", "created_at");

-- CreateIndex
CREATE INDEX "service_request_tenant_id_contract_id_created_at_idx" ON "service_request"("tenant_id", "contract_id", "created_at");

-- CreateIndex
CREATE INDEX "work_order_tenant_id_contract_id_created_at_idx" ON "work_order"("tenant_id", "contract_id", "created_at");

-- AddForeignKey
ALTER TABLE "record_attachment" ADD CONSTRAINT "record_attachment_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_tenant_id_owner_id_fkey" FOREIGN KEY ("tenant_id", "owner_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_location" ADD CONSTRAINT "contract_location_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_location" ADD CONSTRAINT "contract_location_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_location" ADD CONSTRAINT "contract_location_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_sla" ADD CONSTRAINT "contract_sla_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_sla" ADD CONSTRAINT "contract_sla_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_date" ADD CONSTRAINT "contract_date_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_date" ADD CONSTRAINT "contract_date_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_request" ADD CONSTRAINT "service_request_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A file belongs to exactly one record, now including a contract.
ALTER TABLE record_attachment DROP CONSTRAINT record_attachment_parent_check;
ALTER TABLE record_attachment
  ADD CONSTRAINT record_attachment_parent_check
  CHECK (num_nonnulls(asset_id, request_id, work_order_id, compliance_certificate_id, inspection_id, contract_id) = 1);

-- What the database refuses, whatever the API sends.
ALTER TABLE "contract"
  ADD CONSTRAINT contract_kind_valid CHECK (kind IN ('client', 'supplier')),
  ADD CONSTRAINT contract_status_valid CHECK (status IN ('draft', 'active', 'terminated')),
  ADD CONSTRAINT contract_name_valid CHECK (length(name) BETWEEN 1 AND 160 AND length(counterparty) BETWEEN 1 AND 160),
  ADD CONSTRAINT contract_term_valid CHECK (ends_on IS NULL OR ends_on >= starts_on),
  ADD CONSTRAINT contract_break_valid CHECK (break_on IS NULL OR (break_on >= starts_on AND (ends_on IS NULL OR break_on <= ends_on))),
  ADD CONSTRAINT contract_notice_valid CHECK (notice_days BETWEEN 0 AND 730),
  ADD CONSTRAINT contract_value_valid CHECK (annual_value_minor IS NULL OR annual_value_minor BETWEEN 0 AND 2000000000),
  ADD CONSTRAINT contract_currency_valid CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT contract_renewal_needs_end CHECK (NOT auto_renews OR ends_on IS NOT NULL);

ALTER TABLE "contract_sla"
  ADD CONSTRAINT contract_sla_priority_valid CHECK (priority BETWEEN 1 AND 4),
  ADD CONSTRAINT contract_sla_minutes_valid CHECK (
    respond_minutes BETWEEN 1 AND 1051200 AND attend_minutes BETWEEN 1 AND 1051200 AND fix_minutes BETWEEN 1 AND 1051200
  );

ALTER TABLE "contract_date"
  ADD CONSTRAINT contract_date_label_valid CHECK (length(label) BETWEEN 1 AND 120);

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_read ON "contract" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_insert ON "contract" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_update ON "contract" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_delete ON "contract" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contract_location" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_location_read ON "contract_location" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_location_insert ON "contract_location" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_location_update ON "contract_location" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_location_delete ON "contract_location" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contract_sla" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_sla_read ON "contract_sla" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_sla_insert ON "contract_sla" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_sla_update ON "contract_sla" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_sla_delete ON "contract_sla" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contract_date" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_date_read ON "contract_date" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_date_insert ON "contract_date" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_date_update ON "contract_date" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_date_delete ON "contract_date" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'contracts.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager')
  AND NOT 'contracts.manage' = ANY(permissions);

UPDATE "role"
SET permissions = array_append(permissions, 'contracts.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'finance', 'auditor', 'executive')
  AND NOT 'contracts.read' = ANY(permissions);
