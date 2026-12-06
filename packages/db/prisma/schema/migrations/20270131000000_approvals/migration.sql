
-- CreateTable
CREATE TABLE "approval_flow" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "stages" JSONB NOT NULL DEFAULT '[]',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_flow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "flow_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "amount_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "flow" JSONB NOT NULL,
    "state" JSONB NOT NULL,
    "requested_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_delegation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "from_member_id" UUID NOT NULL,
    "to_member_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_delegation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_flow_tenant_id_id_key" ON "approval_flow"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "approval_request_tenant_id_status_idx" ON "approval_request"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "approval_request_tenant_id_entity_type_entity_id_idx" ON "approval_request"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "approval_delegation_tenant_id_to_member_id_idx" ON "approval_delegation"("tenant_id", "to_member_id");

-- One pending approval per record, enforced by the database so two requests at once cannot both start.
CREATE UNIQUE INDEX "approval_request_one_pending" ON "approval_request"("tenant_id", "entity_type", "entity_id") WHERE "status" = 'pending';

-- AddForeignKey
ALTER TABLE "approval_flow" ADD CONSTRAINT "approval_flow_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_tenant_id_flow_id_fkey" FOREIGN KEY ("tenant_id", "flow_id") REFERENCES "approval_flow"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegation" ADD CONSTRAINT "approval_delegation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "approval_flow" ENABLE ROW LEVEL SECURITY;
CREATE POLICY approval_flow_read ON "approval_flow" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_flow_insert ON "approval_flow" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_flow_update ON "approval_flow" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_flow_delete ON "approval_flow" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "approval_request" ENABLE ROW LEVEL SECURITY;
CREATE POLICY approval_request_read ON "approval_request" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_request_insert ON "approval_request" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_request_update ON "approval_request" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_request_delete ON "approval_request" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "approval_delegation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY approval_delegation_read ON "approval_delegation" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_delegation_insert ON "approval_delegation" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_delegation_update ON "approval_delegation" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY approval_delegation_delete ON "approval_delegation" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new one.
UPDATE "role"
SET permissions = array_append(permissions, 'approvals.request'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager')
  AND NOT 'approvals.request' = ANY(permissions);
