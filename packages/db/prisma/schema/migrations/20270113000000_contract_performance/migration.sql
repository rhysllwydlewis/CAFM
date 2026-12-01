-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "cap_bps" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN     "credit_bps" INTEGER,
ADD COLUMN     "dispute_days" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "exclusions_note" TEXT;

-- CreateTable
CREATE TABLE "contract_kpi" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "measure" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "target" DECIMAL(10,2) NOT NULL,
    "comparison" TEXT NOT NULL DEFAULT 'at_least',
    "unit" TEXT NOT NULL DEFAULT 'percent',
    "credit_bps" INTEGER,
    "deducts" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_kpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_kpi_result" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "kpi_id" UUID NOT NULL,
    "period" DATE NOT NULL,
    "actual" DECIMAL(12,3),
    "numerator" INTEGER,
    "denominator" INTEGER,
    "met" BOOLEAN,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_kpi_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_scorecard" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "period" DATE NOT NULL,
    "finalised_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalised_by_id" UUID,
    "monthly_fee_minor" INTEGER,
    "cap_minor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'GBP',

    CONSTRAINT "contract_scorecard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_deduction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "scorecard_id" UUID NOT NULL,
    "kpi_id" UUID NOT NULL,
    "period" DATE NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "dispute_until" DATE NOT NULL,
    "disputed_at" TIMESTAMPTZ(3),
    "disputed_by_id" UUID,
    "dispute_note" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" UUID,
    "resolution_note" TEXT,
    "final_amount_minor" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_deduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_exclusion" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "work_order_id" UUID,
    "starts_on" DATE,
    "ends_on" DATE,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_exclusion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_kpi_tenant_id_contract_id_position_idx" ON "contract_kpi"("tenant_id", "contract_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "contract_kpi_tenant_id_id_key" ON "contract_kpi"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "contract_kpi_result_tenant_id_contract_id_period_idx" ON "contract_kpi_result"("tenant_id", "contract_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "contract_kpi_result_tenant_id_id_key" ON "contract_kpi_result"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_kpi_result_tenant_id_kpi_id_period_key" ON "contract_kpi_result"("tenant_id", "kpi_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "contract_scorecard_tenant_id_id_key" ON "contract_scorecard"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_scorecard_tenant_id_contract_id_period_key" ON "contract_scorecard"("tenant_id", "contract_id", "period");

-- CreateIndex
CREATE INDEX "contract_deduction_tenant_id_contract_id_period_idx" ON "contract_deduction"("tenant_id", "contract_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "contract_deduction_tenant_id_id_key" ON "contract_deduction"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_deduction_tenant_id_scorecard_id_kpi_id_key" ON "contract_deduction"("tenant_id", "scorecard_id", "kpi_id");

-- CreateIndex
CREATE INDEX "contract_exclusion_tenant_id_contract_id_idx" ON "contract_exclusion"("tenant_id", "contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_exclusion_tenant_id_id_key" ON "contract_exclusion"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "contract_kpi" ADD CONSTRAINT "contract_kpi_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_kpi" ADD CONSTRAINT "contract_kpi_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_kpi_result" ADD CONSTRAINT "contract_kpi_result_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_kpi_result" ADD CONSTRAINT "contract_kpi_result_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_kpi_result" ADD CONSTRAINT "contract_kpi_result_tenant_id_kpi_id_fkey" FOREIGN KEY ("tenant_id", "kpi_id") REFERENCES "contract_kpi"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_scorecard" ADD CONSTRAINT "contract_scorecard_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_scorecard" ADD CONSTRAINT "contract_scorecard_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_deduction" ADD CONSTRAINT "contract_deduction_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_deduction" ADD CONSTRAINT "contract_deduction_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_deduction" ADD CONSTRAINT "contract_deduction_tenant_id_scorecard_id_fkey" FOREIGN KEY ("tenant_id", "scorecard_id") REFERENCES "contract_scorecard"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_deduction" ADD CONSTRAINT "contract_deduction_tenant_id_kpi_id_fkey" FOREIGN KEY ("tenant_id", "kpi_id") REFERENCES "contract_kpi"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_exclusion" ADD CONSTRAINT "contract_exclusion_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_exclusion" ADD CONSTRAINT "contract_exclusion_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contract"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_exclusion" ADD CONSTRAINT "contract_exclusion_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "work_order"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- What the database refuses, whatever the API sends.
ALTER TABLE "contract"
  ADD CONSTRAINT contract_credit_valid CHECK (credit_bps IS NULL OR credit_bps BETWEEN 0 AND 10000),
  ADD CONSTRAINT contract_cap_valid CHECK (cap_bps BETWEEN 0 AND 10000),
  ADD CONSTRAINT contract_dispute_days_valid CHECK (dispute_days BETWEEN 0 AND 60);

ALTER TABLE "contract_kpi"
  ADD CONSTRAINT contract_kpi_measure_valid CHECK (measure IN ('sla_respond', 'sla_attend', 'sla_fix', 'ppm_on_time', 'csat', 'manual')),
  ADD CONSTRAINT contract_kpi_comparison_valid CHECK (comparison IN ('at_least', 'at_most')),
  ADD CONSTRAINT contract_kpi_unit_valid CHECK (unit IN ('percent', 'rating', 'number')),
  ADD CONSTRAINT contract_kpi_name_valid CHECK (length(name) BETWEEN 1 AND 120),
  ADD CONSTRAINT contract_kpi_credit_valid CHECK (credit_bps IS NULL OR credit_bps BETWEEN 0 AND 10000),
  ADD CONSTRAINT contract_kpi_target_valid CHECK (target >= 0 AND target <= 1000000);

ALTER TABLE "contract_kpi_result"
  ADD CONSTRAINT contract_kpi_result_source_valid CHECK (source IN ('computed', 'manual')),
  ADD CONSTRAINT contract_kpi_result_period_valid CHECK (EXTRACT(DAY FROM period) = 1),
  ADD CONSTRAINT contract_kpi_result_counts_valid CHECK (
    (numerator IS NULL OR numerator >= 0) AND (denominator IS NULL OR denominator >= 0)
  );

ALTER TABLE "contract_scorecard"
  ADD CONSTRAINT contract_scorecard_period_valid CHECK (EXTRACT(DAY FROM period) = 1);

ALTER TABLE "contract_deduction"
  ADD CONSTRAINT contract_deduction_status_valid CHECK (status IN ('proposed', 'agreed', 'disputed', 'upheld', 'reduced', 'waived')),
  ADD CONSTRAINT contract_deduction_amount_valid CHECK (amount_minor >= 0 AND (final_amount_minor IS NULL OR (final_amount_minor >= 0 AND final_amount_minor <= amount_minor))),
  ADD CONSTRAINT contract_deduction_period_valid CHECK (EXTRACT(DAY FROM period) = 1),
  ADD CONSTRAINT contract_deduction_dispute_needs_note CHECK (status <> 'disputed' OR (disputed_at IS NOT NULL AND length(coalesce(dispute_note, '')) > 0));

ALTER TABLE "contract_exclusion"
  ADD CONSTRAINT contract_exclusion_kind_valid CHECK (kind IN ('client_delay', 'force_majeure', 'other')),
  ADD CONSTRAINT contract_exclusion_reason_valid CHECK (length(reason) BETWEEN 1 AND 500),
  ADD CONSTRAINT contract_exclusion_shape_valid CHECK (
    (work_order_id IS NOT NULL AND starts_on IS NULL AND ends_on IS NULL)
    OR (work_order_id IS NULL AND starts_on IS NOT NULL AND ends_on IS NOT NULL AND ends_on >= starts_on)
  );

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract_kpi" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_kpi_read ON "contract_kpi" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_insert ON "contract_kpi" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_update ON "contract_kpi" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_delete ON "contract_kpi" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract_kpi_result" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_kpi_result_read ON "contract_kpi_result" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_result_insert ON "contract_kpi_result" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_result_update ON "contract_kpi_result" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_kpi_result_delete ON "contract_kpi_result" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract_scorecard" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_scorecard_read ON "contract_scorecard" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_scorecard_insert ON "contract_scorecard" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_scorecard_update ON "contract_scorecard" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_scorecard_delete ON "contract_scorecard" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract_deduction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_deduction_read ON "contract_deduction" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_deduction_insert ON "contract_deduction" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_deduction_update ON "contract_deduction" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_deduction_delete ON "contract_deduction" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contract_exclusion" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_exclusion_read ON "contract_exclusion" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_exclusion_insert ON "contract_exclusion" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_exclusion_update ON "contract_exclusion" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contract_exclusion_delete ON "contract_exclusion" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));
