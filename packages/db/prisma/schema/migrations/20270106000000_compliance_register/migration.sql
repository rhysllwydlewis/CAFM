-- CreateTable
CREATE TABLE "compliance_type" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "discipline" TEXT NOT NULL,
    "legislation" TEXT,
    "guidance" TEXT,
    "jurisdictions" TEXT[],
    "applies_to" TEXT NOT NULL DEFAULT 'location',
    "frequency_months" INTEGER,
    "warn_days" INTEGER NOT NULL DEFAULT 60,
    "result_scheme" TEXT NOT NULL DEFAULT 'pass_fail',
    "evidence_note" TEXT,
    "template_key" TEXT,
    "template_version" INTEGER,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_requirement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "asset_id" UUID,
    "responsible_id" UUID,
    "contractor_name" TEXT,
    "not_applicable" BOOLEAN NOT NULL DEFAULT false,
    "not_applicable_why" TEXT,
    "first_due_on" DATE,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_certificate" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "reference" TEXT,
    "issued_on" DATE NOT NULL,
    "expires_on" DATE,
    "result" TEXT NOT NULL,
    "issued_by" TEXT,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_certificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_remedial" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "certificate_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "severity" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closed_at" TIMESTAMPTZ(3),
    "closed_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_remedial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "compliance_type_tenant_id_active_idx" ON "compliance_type"("tenant_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_type_tenant_id_id_key" ON "compliance_type"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_type_tenant_id_name_key" ON "compliance_type"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "compliance_requirement_tenant_id_location_id_idx" ON "compliance_requirement"("tenant_id", "location_id");

-- CreateIndex
CREATE INDEX "compliance_requirement_tenant_id_type_id_idx" ON "compliance_requirement"("tenant_id", "type_id");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_requirement_tenant_id_id_key" ON "compliance_requirement"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "compliance_certificate_tenant_id_requirement_id_issued_on_idx" ON "compliance_certificate"("tenant_id", "requirement_id", "issued_on");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_certificate_tenant_id_id_key" ON "compliance_certificate"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "compliance_remedial_tenant_id_status_due_on_idx" ON "compliance_remedial"("tenant_id", "status", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_remedial_tenant_id_id_key" ON "compliance_remedial"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "compliance_type" ADD CONSTRAINT "compliance_type_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_requirement" ADD CONSTRAINT "compliance_requirement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_requirement" ADD CONSTRAINT "compliance_requirement_tenant_id_type_id_fkey" FOREIGN KEY ("tenant_id", "type_id") REFERENCES "compliance_type"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_requirement" ADD CONSTRAINT "compliance_requirement_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_requirement" ADD CONSTRAINT "compliance_requirement_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "asset"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_requirement" ADD CONSTRAINT "compliance_requirement_tenant_id_responsible_id_fkey" FOREIGN KEY ("tenant_id", "responsible_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_certificate" ADD CONSTRAINT "compliance_certificate_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_certificate" ADD CONSTRAINT "compliance_certificate_tenant_id_requirement_id_fkey" FOREIGN KEY ("tenant_id", "requirement_id") REFERENCES "compliance_requirement"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_certificate" ADD CONSTRAINT "compliance_certificate_tenant_id_created_by_id_fkey" FOREIGN KEY ("tenant_id", "created_by_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_remedial" ADD CONSTRAINT "compliance_remedial_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_remedial" ADD CONSTRAINT "compliance_remedial_tenant_id_requirement_id_fkey" FOREIGN KEY ("tenant_id", "requirement_id") REFERENCES "compliance_requirement"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_remedial" ADD CONSTRAINT "compliance_remedial_tenant_id_certificate_id_fkey" FOREIGN KEY ("tenant_id", "certificate_id") REFERENCES "compliance_certificate"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "compliance_type" ENABLE ROW LEVEL SECURITY;
CREATE POLICY compliance_type_read ON "compliance_type" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_type_insert ON "compliance_type" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_type_update ON "compliance_type" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_type_delete ON "compliance_type" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "compliance_requirement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY compliance_requirement_read ON "compliance_requirement" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_requirement_insert ON "compliance_requirement" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_requirement_update ON "compliance_requirement" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_requirement_delete ON "compliance_requirement" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "compliance_certificate" ENABLE ROW LEVEL SECURITY;
CREATE POLICY compliance_certificate_read ON "compliance_certificate" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_certificate_insert ON "compliance_certificate" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_certificate_update ON "compliance_certificate" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_certificate_delete ON "compliance_certificate" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "compliance_remedial" ENABLE ROW LEVEL SECURITY;
CREATE POLICY compliance_remedial_read ON "compliance_remedial" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_remedial_insert ON "compliance_remedial" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_remedial_update ON "compliance_remedial" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY compliance_remedial_delete ON "compliance_remedial" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- The database refuses what the API never produces.
ALTER TABLE compliance_type
  ADD CONSTRAINT compliance_type_applies_to_valid CHECK (applies_to IN ('location', 'asset')),
  ADD CONSTRAINT compliance_type_result_scheme_valid CHECK (result_scheme IN ('pass_fail', 'severity', 'none')),
  ADD CONSTRAINT compliance_type_frequency_valid CHECK (frequency_months IS NULL OR frequency_months BETWEEN 1 AND 240),
  ADD CONSTRAINT compliance_type_warn_valid CHECK (warn_days BETWEEN 0 AND 365),
  ADD CONSTRAINT compliance_type_jurisdictions_valid CHECK (jurisdictions <@ ARRAY['england', 'wales', 'scotland', 'northern_ireland']::text[]),
  ADD CONSTRAINT compliance_type_text_valid CHECK (length(btrim(name)) > 0 AND length(name) <= 120);

ALTER TABLE compliance_requirement
  ADD CONSTRAINT compliance_requirement_na_valid CHECK (NOT not_applicable OR (not_applicable_why IS NOT NULL AND length(btrim(not_applicable_why)) > 0));

ALTER TABLE compliance_certificate
  ADD CONSTRAINT compliance_certificate_result_valid CHECK (result IN ('pass', 'fail', 'satisfactory', 'unsatisfactory', 'none')),
  ADD CONSTRAINT compliance_certificate_dates_valid CHECK (expires_on IS NULL OR expires_on >= issued_on);

ALTER TABLE compliance_remedial
  ADD CONSTRAINT compliance_remedial_severity_valid CHECK (severity IN ('c1', 'c2', 'c3', 'fi')),
  ADD CONSTRAINT compliance_remedial_status_valid CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  ADD CONSTRAINT compliance_remedial_text_valid CHECK (length(btrim(title)) > 0 AND length(title) <= 200);

-- Grant the new permissions to the built-in roles that already exist (new organisations get them when their roles are
-- seeded). Only the built-in roles named here, and only where the permission is missing, so changes an administrator
-- has made to other roles are left alone.
UPDATE "role"
SET permissions = array_append(permissions, 'compliance.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'compliance.manage' = ANY(permissions);

UPDATE "role"
SET permissions = array_append(permissions, 'compliance.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance', 'auditor')
  AND NOT 'compliance.read' = ANY(permissions);
