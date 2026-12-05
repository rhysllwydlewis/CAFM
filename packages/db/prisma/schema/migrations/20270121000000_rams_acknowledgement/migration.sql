
-- CreateTable
CREATE TABLE "rams_acknowledgement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rams_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "contractor_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "person_name" TEXT NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rams_acknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rams_acknowledgement_tenant_id_contractor_id_idx" ON "rams_acknowledgement"("tenant_id", "contractor_id");

-- CreateIndex
CREATE UNIQUE INDEX "rams_acknowledgement_tenant_id_id_key" ON "rams_acknowledgement"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rams_acknowledgement_tenant_id_rams_id_version_membership_i_key" ON "rams_acknowledgement"("tenant_id", "rams_id", "version", "membership_id");

-- AddForeignKey
ALTER TABLE "rams_acknowledgement" ADD CONSTRAINT "rams_acknowledgement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams_acknowledgement" ADD CONSTRAINT "rams_acknowledgement_tenant_id_rams_id_fkey" FOREIGN KEY ("tenant_id", "rams_id") REFERENCES "rams"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rams_acknowledgement" ADD CONSTRAINT "rams_acknowledgement_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rams_acknowledgement" ADD CONSTRAINT "rams_acknowledgement_version_valid" CHECK (version >= 1);

ALTER TABLE "rams_acknowledgement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY rams_acknowledgement_read ON "rams_acknowledgement" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_acknowledgement_insert ON "rams_acknowledgement" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_acknowledgement_update ON "rams_acknowledgement" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY rams_acknowledgement_delete ON "rams_acknowledgement" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the Contractor role the new one.
UPDATE "role"
SET permissions = array_append(permissions, 'rams.acknowledge'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key = 'contractor'
  AND NOT 'rams.acknowledge' = ANY(permissions);
