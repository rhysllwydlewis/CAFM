-- AlterTable
ALTER TABLE "inspection" ADD COLUMN     "schedule_id" UUID;

-- CreateTable
CREATE TABLE "inspection_schedule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "template_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "asset_id" UUID,
    "assignee_id" UUID,
    "unit" TEXT NOT NULL,
    "interval_count" INTEGER NOT NULL,
    "start_on" DATE NOT NULL,
    "ends_on" DATE,
    "lead_days" INTEGER NOT NULL DEFAULT 7,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_action" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "item_key" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "due_on" DATE NOT NULL,
    "assignee_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closed_at" TIMESTAMPTZ(3),
    "closed_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_action_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspection_schedule_tenant_id_active_idx" ON "inspection_schedule"("tenant_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_schedule_tenant_id_id_key" ON "inspection_schedule"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_schedule_tenant_id_name_key" ON "inspection_schedule"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "inspection_action_tenant_id_status_due_on_idx" ON "inspection_action"("tenant_id", "status", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_action_tenant_id_id_key" ON "inspection_action"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_action_tenant_id_inspection_id_item_key_key" ON "inspection_action"("tenant_id", "inspection_id", "item_key");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_tenant_id_schedule_id_scheduled_on_key" ON "inspection"("tenant_id", "schedule_id", "scheduled_on");

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_tenant_id_schedule_id_fkey" FOREIGN KEY ("tenant_id", "schedule_id") REFERENCES "inspection_schedule"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_schedule" ADD CONSTRAINT "inspection_schedule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_schedule" ADD CONSTRAINT "inspection_schedule_tenant_id_template_id_fkey" FOREIGN KEY ("tenant_id", "template_id") REFERENCES "inspection_template"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_schedule" ADD CONSTRAINT "inspection_schedule_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_schedule" ADD CONSTRAINT "inspection_schedule_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "asset"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_schedule" ADD CONSTRAINT "inspection_schedule_tenant_id_assignee_id_fkey" FOREIGN KEY ("tenant_id", "assignee_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_action" ADD CONSTRAINT "inspection_action_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_action" ADD CONSTRAINT "inspection_action_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspection"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_action" ADD CONSTRAINT "inspection_action_tenant_id_assignee_id_fkey" FOREIGN KEY ("tenant_id", "assignee_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "inspection_schedule" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_schedule_read ON "inspection_schedule" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_schedule_insert ON "inspection_schedule" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_schedule_update ON "inspection_schedule" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_schedule_delete ON "inspection_schedule" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "inspection_action" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_action_read ON "inspection_action" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_action_insert ON "inspection_action" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_action_update ON "inspection_action" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_action_delete ON "inspection_action" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- The database refuses what the API never produces.
ALTER TABLE inspection_schedule
  ADD CONSTRAINT inspection_schedule_unit_valid CHECK (unit IN ('day', 'week', 'month', 'year')),
  ADD CONSTRAINT inspection_schedule_interval_valid CHECK (interval_count BETWEEN 1 AND 365),
  ADD CONSTRAINT inspection_schedule_lead_valid CHECK (lead_days BETWEEN 0 AND 90),
  ADD CONSTRAINT inspection_schedule_ends_valid CHECK (ends_on IS NULL OR ends_on >= start_on),
  ADD CONSTRAINT inspection_schedule_name_valid CHECK (length(btrim(name)) > 0 AND length(name) <= 120);
ALTER TABLE inspection_action
  ADD CONSTRAINT inspection_action_priority_valid CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  ADD CONSTRAINT inspection_action_status_valid CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  ADD CONSTRAINT inspection_action_closed_valid CHECK ((status IN ('done', 'cancelled')) = (closed_at IS NOT NULL)),
  ADD CONSTRAINT inspection_action_title_valid CHECK (length(btrim(title)) > 0 AND length(title) <= 200);

