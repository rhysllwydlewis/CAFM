-- CreateTable
CREATE TABLE "workflow_definition" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_state" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "initial" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "workflow_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_transition" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "from_key" TEXT NOT NULL,
    "to_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "require_reason" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "workflow_transition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definition_tenant_id_entity_type_key" ON "workflow_definition"("tenant_id", "entity_type");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definition_tenant_id_id_key" ON "workflow_definition"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_state_workflow_id_key_key" ON "workflow_state"("workflow_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_transition_workflow_id_from_key_to_key_key" ON "workflow_transition"("workflow_id", "from_key", "to_key");

-- AddForeignKey
ALTER TABLE "workflow_definition" ADD CONSTRAINT "workflow_definition_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_state" ADD CONSTRAINT "workflow_state_tenant_id_workflow_id_fkey" FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "workflow_definition"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_transition" ADD CONSTRAINT "workflow_transition_tenant_id_workflow_id_fkey" FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "workflow_definition"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "workflow_definition" ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_definition_read ON "workflow_definition" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_definition_insert ON "workflow_definition" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_definition_update ON "workflow_definition" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_definition_delete ON "workflow_definition" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "workflow_state" ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_state_read ON "workflow_state" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_state_insert ON "workflow_state" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_state_update ON "workflow_state" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_state_delete ON "workflow_state" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "workflow_transition" ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_transition_read ON "workflow_transition" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_transition_insert ON "workflow_transition" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_transition_update ON "workflow_transition" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_transition_delete ON "workflow_transition" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));
