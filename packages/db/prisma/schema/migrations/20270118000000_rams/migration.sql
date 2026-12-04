-- CreateTable
CREATE TABLE "rams" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "contractor_id" UUID,
    "location_id" UUID,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "approved_version" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rams_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rams_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "activity" TEXT NOT NULL,
    "hazards" JSONB NOT NULL,
    "method_steps" TEXT[],
    "ppe" TEXT[],
    "emergency" TEXT,
    "valid_until" DATE,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rams_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rams_tenant_id_status_idx" ON "rams"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "rams_tenant_id_contractor_id_idx" ON "rams"("tenant_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "rams_tenant_id_id_key" ON "rams"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rams_tenant_id_number_key" ON "rams"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "rams_version_tenant_id_id_key" ON "rams_version"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rams_version_tenant_id_rams_id_version_key" ON "rams_version"("tenant_id", "rams_id", "version");

-- AddForeignKey
ALTER TABLE "rams" ADD CONSTRAINT "rams_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams" ADD CONSTRAINT "rams_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams" ADD CONSTRAINT "rams_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams_version" ADD CONSTRAINT "rams_version_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams_version" ADD CONSTRAINT "rams_version_tenant_id_rams_id_fkey" FOREIGN KEY ("tenant_id", "rams_id") REFERENCES "rams"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rams" ADD CONSTRAINT "rams_status_valid"
  CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'retired'));
ALTER TABLE "rams_version" ADD CONSTRAINT "rams_version_status_valid"
  CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'superseded'));
ALTER TABLE "rams_version" ADD CONSTRAINT "rams_version_number_positive" CHECK (version >= 1);

ALTER TABLE "rams" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rams_read ON "rams" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_insert ON "rams" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_update ON "rams" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_delete ON "rams" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "rams_version" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rams_version_read ON "rams_version" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_version_insert ON "rams_version" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_version_update ON "rams_version" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_version_delete ON "rams_version" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'safety.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance', 'auditor')
  AND NOT 'safety.read' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'rams.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'rams.manage' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'rams.approve'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'rams.approve' = ANY(permissions);
