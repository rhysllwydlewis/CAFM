-- CreateTable
CREATE TABLE "inspection_round" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "location_id" UUID NOT NULL,
    "assignee_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "round_checkpoint" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "instructions" TEXT,
    "location_id" UUID,
    "asset_id" UUID,
    "code" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "round_checkpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_round_run" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "round_name" TEXT NOT NULL,
    "location_id" UUID NOT NULL,
    "checkpoints" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "started_by_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "ended_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "inspection_round_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "round_scan" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "checkpoint_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'ok',
    "note" TEXT,
    "scanned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scanned_by_id" UUID NOT NULL,

    CONSTRAINT "round_scan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspection_round_tenant_id_active_idx" ON "inspection_round"("tenant_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_round_tenant_id_id_key" ON "inspection_round"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_round_tenant_id_name_key" ON "inspection_round"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "round_checkpoint_tenant_id_round_id_position_idx" ON "round_checkpoint"("tenant_id", "round_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "round_checkpoint_tenant_id_id_key" ON "round_checkpoint"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "round_checkpoint_tenant_id_code_key" ON "round_checkpoint"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "inspection_round_run_tenant_id_status_started_at_idx" ON "inspection_round_run"("tenant_id", "status", "started_at");

-- CreateIndex
CREATE INDEX "inspection_round_run_tenant_id_round_id_started_at_idx" ON "inspection_round_run"("tenant_id", "round_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_round_run_tenant_id_id_key" ON "inspection_round_run"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "round_scan_tenant_id_id_key" ON "round_scan"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "round_scan_tenant_id_run_id_checkpoint_id_key" ON "round_scan"("tenant_id", "run_id", "checkpoint_id");

-- AddForeignKey
ALTER TABLE "inspection_round" ADD CONSTRAINT "inspection_round_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round" ADD CONSTRAINT "inspection_round_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round" ADD CONSTRAINT "inspection_round_tenant_id_assignee_id_fkey" FOREIGN KEY ("tenant_id", "assignee_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_checkpoint" ADD CONSTRAINT "round_checkpoint_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_checkpoint" ADD CONSTRAINT "round_checkpoint_tenant_id_round_id_fkey" FOREIGN KEY ("tenant_id", "round_id") REFERENCES "inspection_round"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_checkpoint" ADD CONSTRAINT "round_checkpoint_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_checkpoint" ADD CONSTRAINT "round_checkpoint_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "asset"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round_run" ADD CONSTRAINT "inspection_round_run_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round_run" ADD CONSTRAINT "inspection_round_run_tenant_id_round_id_fkey" FOREIGN KEY ("tenant_id", "round_id") REFERENCES "inspection_round"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round_run" ADD CONSTRAINT "inspection_round_run_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "location"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_round_run" ADD CONSTRAINT "inspection_round_run_tenant_id_started_by_id_fkey" FOREIGN KEY ("tenant_id", "started_by_id") REFERENCES "membership"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_scan" ADD CONSTRAINT "round_scan_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_scan" ADD CONSTRAINT "round_scan_tenant_id_run_id_fkey" FOREIGN KEY ("tenant_id", "run_id") REFERENCES "inspection_round_run"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_scan" ADD CONSTRAINT "round_scan_tenant_id_checkpoint_id_fkey" FOREIGN KEY ("tenant_id", "checkpoint_id") REFERENCES "round_checkpoint"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "inspection_round" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_round_read ON "inspection_round" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_insert ON "inspection_round" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_update ON "inspection_round" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_delete ON "inspection_round" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "round_checkpoint" ENABLE ROW LEVEL SECURITY;
CREATE POLICY round_checkpoint_read ON "round_checkpoint" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_checkpoint_insert ON "round_checkpoint" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_checkpoint_update ON "round_checkpoint" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_checkpoint_delete ON "round_checkpoint" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "inspection_round_run" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_round_run_read ON "inspection_round_run" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_run_insert ON "inspection_round_run" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_run_update ON "inspection_round_run" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY inspection_round_run_delete ON "inspection_round_run" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "round_scan" ENABLE ROW LEVEL SECURITY;
CREATE POLICY round_scan_read ON "round_scan" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_scan_insert ON "round_scan" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_scan_update ON "round_scan" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY round_scan_delete ON "round_scan" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- The database refuses what the API never produces.
ALTER TABLE round_checkpoint
  ADD CONSTRAINT round_checkpoint_label_valid CHECK (length(btrim(label)) > 0),
  ADD CONSTRAINT round_checkpoint_code_valid CHECK (length(code) BETWEEN 16 AND 64),
  ADD CONSTRAINT round_checkpoint_position_valid CHECK (position >= 0);
ALTER TABLE inspection_round
  ADD CONSTRAINT inspection_round_name_valid CHECK (length(btrim(name)) > 0);
ALTER TABLE inspection_round_run
  ADD CONSTRAINT inspection_round_run_status_valid CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  ADD CONSTRAINT inspection_round_run_ended_valid CHECK ((status = 'in_progress') = (ended_at IS NULL));
ALTER TABLE round_scan
  ADD CONSTRAINT round_scan_method_valid CHECK (method IN ('qr', 'nfc', 'manual')),
  ADD CONSTRAINT round_scan_outcome_valid CHECK (outcome IN ('ok', 'issue')),
  ADD CONSTRAINT round_scan_manual_note_valid CHECK (method <> 'manual' OR length(btrim(coalesce(note, ''))) > 0);
