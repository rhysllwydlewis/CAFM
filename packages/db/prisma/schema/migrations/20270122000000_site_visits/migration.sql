-- CreateTable
CREATE TABLE "site_access_rule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radius_metres" INTEGER NOT NULL DEFAULT 200,
    "induction_required" BOOLEAN NOT NULL DEFAULT true,
    "induction_valid_days" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_access_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_induction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "recorded_by_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_induction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_visit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "signed_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signed_out_at" TIMESTAMPTZ(3),
    "in_distance_m" INTEGER,
    "out_distance_m" INTEGER,
    "in_checked" BOOLEAN NOT NULL DEFAULT false,
    "out_checked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_access_rule_tenant_id_id_key" ON "site_access_rule"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "site_access_rule_tenant_id_location_id_key" ON "site_access_rule"("tenant_id", "location_id");

-- CreateIndex
CREATE INDEX "site_induction_tenant_id_location_id_membership_id_idx" ON "site_induction"("tenant_id", "location_id", "membership_id");

-- CreateIndex
CREATE INDEX "site_induction_tenant_id_contractor_id_idx" ON "site_induction"("tenant_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "site_induction_tenant_id_id_key" ON "site_induction"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "site_visit_tenant_id_location_id_signed_in_at_idx" ON "site_visit"("tenant_id", "location_id", "signed_in_at");

-- CreateIndex
CREATE INDEX "site_visit_tenant_id_contractor_id_idx" ON "site_visit"("tenant_id", "contractor_id");

-- CreateIndex
CREATE INDEX "site_visit_tenant_id_membership_id_signed_out_at_idx" ON "site_visit"("tenant_id", "membership_id", "signed_out_at");

-- CreateIndex
CREATE UNIQUE INDEX "site_visit_tenant_id_id_key" ON "site_visit"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "site_access_rule" ADD CONSTRAINT "site_access_rule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_access_rule" ADD CONSTRAINT "site_access_rule_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_induction" ADD CONSTRAINT "site_induction_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_induction" ADD CONSTRAINT "site_induction_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_induction" ADD CONSTRAINT "site_induction_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_induction" ADD CONSTRAINT "site_induction_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "membership"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "membership"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "site_access_rule" ADD CONSTRAINT "site_access_rule_valid"
  CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND radius_metres BETWEEN 10 AND 5000
    AND (induction_valid_days IS NULL OR induction_valid_days BETWEEN 1 AND 3650));
ALTER TABLE "site_induction" ADD CONSTRAINT "site_induction_window_valid"
  CHECK (expires_at IS NULL OR expires_at > completed_at);
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_window_valid"
  CHECK (signed_out_at IS NULL OR signed_out_at >= signed_in_at);
ALTER TABLE "site_visit" ADD CONSTRAINT "site_visit_distance_valid"
  CHECK ((in_distance_m IS NULL OR in_distance_m >= 0) AND (out_distance_m IS NULL OR out_distance_m >= 0));
-- A person can be signed in to one site at a time.
CREATE UNIQUE INDEX "site_visit_one_open_per_person" ON "site_visit"("tenant_id", "membership_id") WHERE signed_out_at IS NULL;

ALTER TABLE "site_access_rule" ENABLE ROW LEVEL SECURITY;
CREATE POLICY site_access_rule_read ON "site_access_rule" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_access_rule_insert ON "site_access_rule" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_access_rule_update ON "site_access_rule" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_access_rule_delete ON "site_access_rule" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "site_induction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY site_induction_read ON "site_induction" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_induction_insert ON "site_induction" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_induction_update ON "site_induction" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_induction_delete ON "site_induction" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "site_visit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY site_visit_read ON "site_visit" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_visit_insert ON "site_visit" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_visit_update ON "site_visit" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY site_visit_delete ON "site_visit" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the Contractor role the new one.
UPDATE "role"
SET permissions = array_append(permissions, 'site_visits.record'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key = 'contractor'
  AND NOT 'site_visits.record' = ANY(permissions);
