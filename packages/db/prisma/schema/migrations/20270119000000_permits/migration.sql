-- CreateTable
CREATE TABLE "permit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "location_id" UUID NOT NULL,
    "work_order_id" UUID,
    "contractor_id" UUID,
    "rams_id" UUID,
    "receiver_name" TEXT NOT NULL,
    "controls" TEXT[],
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "fire_watch_minutes" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "issued_by_id" UUID,
    "issued_at" TIMESTAMPTZ(3),
    "accepted_by_id" UUID,
    "accepted_at" TIMESTAMPTZ(3),
    "completed_by_id" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(3),
    "status_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_isolation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "permit_id" UUID NOT NULL,
    "ref" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "lock_number" TEXT,
    "tag_number" TEXT,
    "state" TEXT NOT NULL DEFAULT 'planned',
    "applied_by_id" UUID,
    "applied_at" TIMESTAMPTZ(3),
    "restored_by_id" UUID,
    "restored_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permit_isolation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "permit_tenant_id_status_idx" ON "permit"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "permit_tenant_id_location_id_idx" ON "permit"("tenant_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "permit_tenant_id_id_key" ON "permit"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "permit_tenant_id_number_key" ON "permit"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "permit_isolation_tenant_id_id_key" ON "permit_isolation"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "permit_isolation_tenant_id_permit_id_ref_key" ON "permit_isolation"("tenant_id", "permit_id", "ref");

-- AddForeignKey
ALTER TABLE "permit" ADD CONSTRAINT "permit_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit" ADD CONSTRAINT "permit_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit" ADD CONSTRAINT "permit_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "work_order"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit" ADD CONSTRAINT "permit_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit" ADD CONSTRAINT "permit_tenant_id_rams_id_fkey" FOREIGN KEY ("tenant_id", "rams_id") REFERENCES "rams"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_isolation" ADD CONSTRAINT "permit_isolation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_isolation" ADD CONSTRAINT "permit_isolation_tenant_id_permit_id_fkey" FOREIGN KEY ("tenant_id", "permit_id") REFERENCES "permit"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;




ALTER TABLE "permit" ADD CONSTRAINT "permit_status_valid"
  CHECK (status IN ('requested', 'approved', 'issued', 'accepted', 'suspended', 'completed', 'closed', 'cancelled'));
ALTER TABLE "permit" ADD CONSTRAINT "permit_type_valid"
  CHECK (type IN ('hot_works', 'working_at_height', 'confined_space', 'electrical_isolation', 'roof_access'));
ALTER TABLE "permit" ADD CONSTRAINT "permit_window_valid" CHECK (valid_until > valid_from);
ALTER TABLE "permit" ADD CONSTRAINT "permit_fire_watch_valid"
  CHECK (fire_watch_minutes IS NULL OR fire_watch_minutes BETWEEN 0 AND 480);
ALTER TABLE "permit_isolation" ADD CONSTRAINT "permit_isolation_state_valid"
  CHECK (state IN ('planned', 'isolated', 'restored'));

ALTER TABLE "permit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY permit_read ON "permit" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_insert ON "permit" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_update ON "permit" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_delete ON "permit" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "permit_isolation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY permit_isolation_read ON "permit_isolation" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_isolation_insert ON "permit_isolation" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_isolation_update ON "permit_isolation" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY permit_isolation_delete ON "permit_isolation" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'permit.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'permit.manage' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'permit.approve'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'permit.approve' = ANY(permissions);
