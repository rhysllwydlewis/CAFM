-- CreateTable
CREATE TABLE "rfq" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "work_order_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "closes_at" TIMESTAMPTZ(3),
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "awarded_quote_id" UUID,
    "awarded_by_id" UUID,
    "awarded_at" TIMESTAMPTZ(3),
    "award_note" TEXT,
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rfq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_invitation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rfq_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'invited',
    "decline_note" TEXT,
    "invited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(3),

    CONSTRAINT "rfq_invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_quote" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rfq_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "lead_time_days" INTEGER NOT NULL,
    "warranty_months" INTEGER NOT NULL DEFAULT 0,
    "valid_until" DATE,
    "note" TEXT,
    "total_minor" INTEGER NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rfq_quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_quote_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_minor" INTEGER NOT NULL,
    "line_minor" INTEGER NOT NULL,

    CONSTRAINT "rfq_quote_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rfq_tenant_id_status_idx" ON "rfq"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "rfq_tenant_id_work_order_id_idx" ON "rfq"("tenant_id", "work_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_tenant_id_id_key" ON "rfq"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_tenant_id_number_key" ON "rfq"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "rfq_invitation_tenant_id_contractor_id_idx" ON "rfq_invitation"("tenant_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_invitation_tenant_id_rfq_id_contractor_id_key" ON "rfq_invitation"("tenant_id", "rfq_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_quote_tenant_id_id_key" ON "rfq_quote"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_quote_tenant_id_rfq_id_contractor_id_key" ON "rfq_quote"("tenant_id", "rfq_id", "contractor_id");

-- CreateIndex
CREATE INDEX "rfq_quote_line_tenant_id_quote_id_idx" ON "rfq_quote_line"("tenant_id", "quote_id");

-- AddForeignKey
ALTER TABLE "rfq" ADD CONSTRAINT "rfq_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq" ADD CONSTRAINT "rfq_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "work_order"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_invitation" ADD CONSTRAINT "rfq_invitation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_invitation" ADD CONSTRAINT "rfq_invitation_tenant_id_rfq_id_fkey" FOREIGN KEY ("tenant_id", "rfq_id") REFERENCES "rfq"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_invitation" ADD CONSTRAINT "rfq_invitation_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote" ADD CONSTRAINT "rfq_quote_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote" ADD CONSTRAINT "rfq_quote_tenant_id_rfq_id_fkey" FOREIGN KEY ("tenant_id", "rfq_id") REFERENCES "rfq"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote" ADD CONSTRAINT "rfq_quote_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote_line" ADD CONSTRAINT "rfq_quote_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote_line" ADD CONSTRAINT "rfq_quote_line_tenant_id_quote_id_fkey" FOREIGN KEY ("tenant_id", "quote_id") REFERENCES "rfq_quote"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "rfq" ADD CONSTRAINT "rfq_status_valid" CHECK (status IN ('draft', 'open', 'awarded', 'cancelled'));
ALTER TABLE "rfq_invitation" ADD CONSTRAINT "rfq_invitation_status_valid" CHECK (status IN ('invited', 'declined', 'quoted'));
ALTER TABLE "rfq_quote" ADD CONSTRAINT "rfq_quote_status_valid" CHECK (status IN ('submitted', 'awarded', 'not_awarded'));
ALTER TABLE "rfq_quote" ADD CONSTRAINT "rfq_quote_amounts_valid"
  CHECK (lead_time_days BETWEEN 0 AND 1000 AND warranty_months BETWEEN 0 AND 240 AND total_minor >= 0);
ALTER TABLE "rfq_quote_line" ADD CONSTRAINT "rfq_quote_line_amounts_valid"
  CHECK (quantity > 0 AND unit_minor >= 0 AND line_minor >= 0);

ALTER TABLE "rfq" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfq_read ON "rfq" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_insert ON "rfq" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_update ON "rfq" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_delete ON "rfq" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "rfq_invitation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfq_invitation_read ON "rfq_invitation" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_invitation_insert ON "rfq_invitation" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_invitation_update ON "rfq_invitation" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_invitation_delete ON "rfq_invitation" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "rfq_quote" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfq_quote_read ON "rfq_quote" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_insert ON "rfq_quote" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_update ON "rfq_quote" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_delete ON "rfq_quote" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "rfq_quote_line" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfq_quote_line_read ON "rfq_quote_line" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_line_insert ON "rfq_quote_line" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_line_update ON "rfq_quote_line" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rfq_quote_line_delete ON "rfq_quote_line" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'rfq.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager')
  AND NOT 'rfq.manage' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'quotes.submit'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key = 'contractor'
  AND NOT 'quotes.submit' = ANY(permissions);
