-- CreateTable
CREATE TABLE "inspection_template" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "discipline" TEXT,
    "scoring" TEXT NOT NULL DEFAULT 'pass_fail',
    "pass_mark_percent" INTEGER NOT NULL DEFAULT 80,
    "sections" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "template_id" UUID NOT NULL,
    "template_name" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "scoring" TEXT NOT NULL,
    "pass_mark_percent" INTEGER NOT NULL,
    "location_id" UUID NOT NULL,
    "asset_id" UUID,
    "assignee_id" UUID,
    "scheduled_on" DATE,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "completed_by_id" UUID,
    "outcome" TEXT,
    "score_percent" DECIMAL(5,1),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_answer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "item_key" TEXT NOT NULL,
    "value" TEXT,
    "number_value" DECIMAL(18,6),
    "note" TEXT,
    "answered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_by_id" UUID NOT NULL,

    CONSTRAINT "inspection_answer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspection_template_tenant_id_active_idx" ON "inspection_template"("tenant_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_template_tenant_id_id_key" ON "inspection_template"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_template_tenant_id_name_key" ON "inspection_template"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "inspection_tenant_id_status_scheduled_on_idx" ON "inspection"("tenant_id", "status", "scheduled_on");

-- CreateIndex
CREATE INDEX "inspection_tenant_id_location_id_idx" ON "inspection"("tenant_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_tenant_id_id_key" ON "inspection"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_tenant_id_number_key" ON "inspection"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_answer_tenant_id_id_key" ON "inspection_answer"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_answer_tenant_id_inspection_id_item_key_key" ON "inspection_answer"("tenant_id", "inspection_id", "item_key");

-- AddForeignKey
ALTER TABLE "inspection_template" ADD CONSTRAINT "inspection_template_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_template_id_fkey" FOREIGN KEY ("tenant_id", "template_id") REFERENCES "inspection_template"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "asset"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_assignee_id_fkey" FOREIGN KEY ("tenant_id", "assignee_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_answer" ADD CONSTRAINT "inspection_answer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_answer" ADD CONSTRAINT "inspection_answer_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspection"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "inspection_template" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_template_read ON "inspection_template" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_template_insert ON "inspection_template" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_template_update ON "inspection_template" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_template_delete ON "inspection_template" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "inspection" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_read ON "inspection" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_insert ON "inspection" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_update ON "inspection" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_delete ON "inspection" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "inspection_answer" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_answer_read ON "inspection_answer" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_answer_insert ON "inspection_answer" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_answer_update ON "inspection_answer" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_answer_delete ON "inspection_answer" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- The database refuses what the API never produces.
ALTER TABLE inspection_template
  ADD CONSTRAINT inspection_template_scoring_valid CHECK (scoring IN ('none', 'pass_fail', 'score')),
  ADD CONSTRAINT inspection_template_pass_mark_valid CHECK (pass_mark_percent BETWEEN 1 AND 100),
  ADD CONSTRAINT inspection_template_text_valid CHECK (length(btrim(name)) > 0 AND length(name) <= 120);

ALTER TABLE inspection
  ADD CONSTRAINT inspection_status_valid CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  ADD CONSTRAINT inspection_outcome_valid CHECK (outcome IS NULL OR outcome IN ('pass', 'fail', 'not_scored')),
  ADD CONSTRAINT inspection_scoring_valid CHECK (scoring IN ('none', 'pass_fail', 'score')),
  ADD CONSTRAINT inspection_completed_valid CHECK ((status = 'completed') = (completed_at IS NOT NULL AND outcome IS NOT NULL));

ALTER TABLE inspection_answer
  ADD CONSTRAINT inspection_answer_value_valid CHECK (value IS NULL OR value IN ('pass', 'fail', 'na', 'yes', 'no'));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'inspections.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'inspections.manage' = ANY(permissions);

UPDATE "role"
SET permissions = array_append(permissions, 'inspections.perform'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'planner', 'technician', 'compliance')
  AND NOT 'inspections.perform' = ANY(permissions);

UPDATE "role"
SET permissions = array_append(permissions, 'inspections.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'helpdesk', 'planner', 'technician', 'compliance', 'auditor')
  AND NOT 'inspections.read' = ANY(permissions);

