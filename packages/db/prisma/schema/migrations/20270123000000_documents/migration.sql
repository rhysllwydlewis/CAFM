-- AlterTable
ALTER TABLE "record_attachment" ADD COLUMN     "document_id" UUID;

-- CreateTable
CREATE TABLE "document_folder" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_type" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "require_expiry" BOOLEAN NOT NULL DEFAULT false,
    "require_review" BOOLEAN NOT NULL DEFAULT false,
    "required_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "folder_id" UUID,
    "type_id" UUID,
    "title" TEXT NOT NULL,
    "reference" TEXT,
    "issuer" TEXT,
    "description" TEXT,
    "expires_on" DATE,
    "review_on" DATE,
    "status" TEXT NOT NULL DEFAULT 'active',
    "checked_out_by_id" UUID,
    "checked_out_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "attachment_id" UUID NOT NULL,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_link" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "record_type" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_folder_tenant_id_id_key" ON "document_folder"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_folder_tenant_id_parent_id_name_key" ON "document_folder"("tenant_id", "parent_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "document_type_tenant_id_id_key" ON "document_type"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_type_tenant_id_key_key" ON "document_type"("tenant_id", "key");

-- CreateIndex
CREATE INDEX "document_tenant_id_folder_id_idx" ON "document"("tenant_id", "folder_id");

-- CreateIndex
CREATE INDEX "document_tenant_id_expires_on_idx" ON "document"("tenant_id", "expires_on");

-- CreateIndex
CREATE INDEX "document_tenant_id_review_on_idx" ON "document"("tenant_id", "review_on");

-- CreateIndex
CREATE UNIQUE INDEX "document_tenant_id_id_key" ON "document"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_tenant_id_id_key" ON "document_version"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_tenant_id_document_id_number_key" ON "document_version"("tenant_id", "document_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_tenant_id_attachment_id_key" ON "document_version"("tenant_id", "attachment_id");

-- CreateIndex
CREATE INDEX "document_link_tenant_id_record_type_record_id_idx" ON "document_link"("tenant_id", "record_type", "record_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_link_tenant_id_document_id_record_type_record_id_key" ON "document_link"("tenant_id", "document_id", "record_type", "record_id");

-- CreateIndex
CREATE INDEX "record_attachment_tenant_id_document_id_created_at_idx" ON "record_attachment"("tenant_id", "document_id", "created_at");

-- AddForeignKey
ALTER TABLE "record_attachment" ADD CONSTRAINT "record_attachment_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_folder" ADD CONSTRAINT "document_folder_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_folder" ADD CONSTRAINT "document_folder_tenant_id_parent_id_fkey" FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "document_folder"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_type" ADD CONSTRAINT "document_type_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_folder_id_fkey" FOREIGN KEY ("tenant_id", "folder_id") REFERENCES "document_folder"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_type_id_fkey" FOREIGN KEY ("tenant_id", "type_id") REFERENCES "document_type"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_tenant_id_attachment_id_fkey" FOREIGN KEY ("tenant_id", "attachment_id") REFERENCES "record_attachment"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_link" ADD CONSTRAINT "document_link_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_link" ADD CONSTRAINT "document_link_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;



-- A file belongs to exactly one record, now including a document's version.
ALTER TABLE record_attachment DROP CONSTRAINT record_attachment_parent_check;
ALTER TABLE record_attachment
  ADD CONSTRAINT record_attachment_parent_check
  CHECK (num_nonnulls(asset_id, request_id, work_order_id, compliance_certificate_id, inspection_id, contract_id, contractor_document_id, document_id) = 1);

-- What the database refuses, whatever the API sends.
ALTER TABLE "document_folder"
  ADD CONSTRAINT document_folder_name_valid CHECK (length(name) BETWEEN 1 AND 120);
ALTER TABLE "document_type"
  ADD CONSTRAINT document_type_valid CHECK (length(name) BETWEEN 1 AND 120 AND length(key) BETWEEN 1 AND 40
    AND required_fields <@ ARRAY['reference', 'issuer', 'description']::text[]);
ALTER TABLE "document"
  ADD CONSTRAINT document_title_valid CHECK (length(title) BETWEEN 1 AND 200),
  ADD CONSTRAINT document_status_valid CHECK (status IN ('active', 'archived')),
  ADD CONSTRAINT document_checkout_valid CHECK ((checked_out_by_id IS NULL) = (checked_out_at IS NULL));
ALTER TABLE "document_version"
  ADD CONSTRAINT document_version_number_valid CHECK (number >= 1);
ALTER TABLE "document_link"
  ADD CONSTRAINT document_link_type_valid CHECK (record_type IN ('asset', 'location', 'contract', 'contractor', 'work_order', 'request'));

ALTER TABLE "document_folder" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_folder_read ON "document_folder" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_folder_insert ON "document_folder" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_folder_update ON "document_folder" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_folder_delete ON "document_folder" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "document_type" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_type_read ON "document_type" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_type_insert ON "document_type" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_type_update ON "document_type" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_type_delete ON "document_type" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "document" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_read ON "document" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_insert ON "document" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_update ON "document" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_delete ON "document" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "document_version" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_version_read ON "document_version" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_version_insert ON "document_version" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_version_update ON "document_version" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_version_delete ON "document_version" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "document_link" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_link_read ON "document_link" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_link_insert ON "document_link" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_link_update ON "document_link" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_link_delete ON "document_link" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- Existing organisations keep their stored role permissions, so give the built-in roles the new ones.
UPDATE "role"
SET permissions = array_append(permissions, 'documents.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'helpdesk', 'planner', 'compliance', 'auditor')
  AND NOT 'documents.read' = ANY(permissions);
UPDATE "role"
SET permissions = array_append(permissions, 'documents.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'documents.manage' = ANY(permissions);
