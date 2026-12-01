-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "sor_adjustment_bps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sor_library_id" UUID;

-- AlterTable
ALTER TABLE "work_order_cost" ADD COLUMN     "sor_adjustment_bps" INTEGER,
ADD COLUMN     "sor_item_id" UUID;

-- CreateTable
CREATE TABLE "sor_library" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "edition" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sor_library_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sor_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "library_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "rate_minor" INTEGER NOT NULL,
    "trade" TEXT,
    "category" TEXT,
    "cost_kind" TEXT NOT NULL DEFAULT 'subcontract',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sor_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sor_library_tenant_id_id_key" ON "sor_library"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sor_library_tenant_id_name_key" ON "sor_library"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "sor_item_tenant_id_library_id_description_idx" ON "sor_item"("tenant_id", "library_id", "description");

-- CreateIndex
CREATE UNIQUE INDEX "sor_item_tenant_id_id_key" ON "sor_item"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sor_item_tenant_id_library_id_code_key" ON "sor_item"("tenant_id", "library_id", "code");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_tenant_id_sor_library_id_fkey" FOREIGN KEY ("tenant_id", "sor_library_id") REFERENCES "sor_library"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sor_library" ADD CONSTRAINT "sor_library_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sor_item" ADD CONSTRAINT "sor_item_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sor_item" ADD CONSTRAINT "sor_item_tenant_id_library_id_fkey" FOREIGN KEY ("tenant_id", "library_id") REFERENCES "sor_library"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_cost" ADD CONSTRAINT "work_order_cost_tenant_id_sor_item_id_fkey" FOREIGN KEY ("tenant_id", "sor_item_id") REFERENCES "sor_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- What the database refuses, whatever the API sends.
ALTER TABLE "sor_library"
  ADD CONSTRAINT sor_library_source_valid CHECK (source IN ('nhf', 'm3', 'custom')),
  ADD CONSTRAINT sor_library_name_valid CHECK (length(name) BETWEEN 1 AND 120),
  ADD CONSTRAINT sor_library_currency_valid CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE "sor_item"
  ADD CONSTRAINT sor_item_code_valid CHECK (length(code) BETWEEN 1 AND 40),
  ADD CONSTRAINT sor_item_description_valid CHECK (length(description) BETWEEN 1 AND 300),
  ADD CONSTRAINT sor_item_unit_valid CHECK (length(unit) BETWEEN 1 AND 20),
  ADD CONSTRAINT sor_item_rate_valid CHECK (rate_minor BETWEEN 0 AND 100000000),
  ADD CONSTRAINT sor_item_cost_kind_valid CHECK (cost_kind IN ('labour', 'parts', 'subcontract'));

ALTER TABLE "contract"
  ADD CONSTRAINT contract_sor_adjustment_valid CHECK (sor_adjustment_bps BETWEEN -5000 AND 5000),
  ADD CONSTRAINT contract_sor_adjustment_needs_library CHECK (sor_library_id IS NOT NULL OR sor_adjustment_bps = 0);

ALTER TABLE "work_order_cost"
  ADD CONSTRAINT work_order_cost_sor_valid CHECK (sor_item_id IS NOT NULL OR sor_adjustment_bps IS NULL);

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "sor_library" ENABLE ROW LEVEL SECURITY;
CREATE POLICY sor_library_read ON "sor_library" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_library_insert ON "sor_library" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_library_update ON "sor_library" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_library_delete ON "sor_library" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "sor_item" ENABLE ROW LEVEL SECURITY;
CREATE POLICY sor_item_read ON "sor_item" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_item_insert ON "sor_item" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_item_update ON "sor_item" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY sor_item_delete ON "sor_item" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));
