-- CreateTable
CREATE TABLE "retention_policy" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "data_type" TEXT NOT NULL,
    "retention_days" INTEGER,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "retention_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_hold" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "placed_by_id" UUID,
    "placed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(3),
    "released_by_id" UUID,
    "release_reason" TEXT,

    CONSTRAINT "legal_hold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "retention_policy_tenant_id_id_key" ON "retention_policy"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "retention_policy_tenant_id_data_type_key" ON "retention_policy"("tenant_id", "data_type");

-- CreateIndex
CREATE INDEX "legal_hold_tenant_id_entity_type_entity_id_idx" ON "legal_hold"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "legal_hold_tenant_id_released_at_idx" ON "legal_hold"("tenant_id", "released_at");

-- CreateIndex
CREATE UNIQUE INDEX "legal_hold_tenant_id_id_key" ON "legal_hold"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "retention_policy" ADD CONSTRAINT "retention_policy_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_hold" ADD CONSTRAINT "legal_hold_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One active hold per record; released holds stay as history.
CREATE UNIQUE INDEX "legal_hold_active_key" ON "legal_hold"("tenant_id", "entity_type", "entity_id") WHERE "released_at" IS NULL;
ALTER TABLE "retention_policy" ADD CONSTRAINT "retention_policy_days_check" CHECK ("retention_days" IS NULL OR "retention_days" > 0);

-- RLS: separate read and write policies, as for every tenant-owned table.
ALTER TABLE "retention_policy" ENABLE ROW LEVEL SECURITY;
CREATE POLICY retention_policy_read ON "retention_policy" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY retention_policy_insert ON "retention_policy" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY retention_policy_update ON "retention_policy" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY retention_policy_delete ON "retention_policy" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- RLS: separate read and write policies, as for every tenant-owned table.
ALTER TABLE "legal_hold" ENABLE ROW LEVEL SECURITY;
CREATE POLICY legal_hold_read ON "legal_hold" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY legal_hold_insert ON "legal_hold" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY legal_hold_update ON "legal_hold" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY legal_hold_delete ON "legal_hold" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));
