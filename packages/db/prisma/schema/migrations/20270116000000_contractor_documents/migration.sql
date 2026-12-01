-- AlterTable
ALTER TABLE "contractor" ADD COLUMN     "required_documents" TEXT[] DEFAULT ARRAY['public_liability', 'employers_liability']::TEXT[];

-- AlterTable
ALTER TABLE "record_attachment" ADD COLUMN     "contractor_document_id" UUID;

-- CreateTable
CREATE TABLE "contractor_document" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "type_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "reference" TEXT,
    "cover_minor" INTEGER,
    "issued_on" DATE,
    "expires_on" DATE,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contractor_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contractor_document_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contractor_id" UUID NOT NULL,
    "type_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "note" TEXT,
    "due_on" DATE,
    "requested_by_id" UUID,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fulfilled_at" TIMESTAMPTZ(3),

    CONSTRAINT "contractor_document_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contractor_document_tenant_id_contractor_id_type_key_idx" ON "contractor_document"("tenant_id", "contractor_id", "type_key");

-- CreateIndex
CREATE INDEX "contractor_document_tenant_id_expires_on_idx" ON "contractor_document"("tenant_id", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_document_tenant_id_id_key" ON "contractor_document"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "contractor_document_request_tenant_id_contractor_id_request_idx" ON "contractor_document_request"("tenant_id", "contractor_id", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_document_request_tenant_id_id_key" ON "contractor_document_request"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "record_attachment_tenant_id_contractor_document_id_created__idx" ON "record_attachment"("tenant_id", "contractor_document_id", "created_at");

-- AddForeignKey
ALTER TABLE "record_attachment" ADD CONSTRAINT "record_attachment_tenant_id_contractor_document_id_fkey" FOREIGN KEY ("tenant_id", "contractor_document_id") REFERENCES "contractor_document"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_document" ADD CONSTRAINT "contractor_document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_document" ADD CONSTRAINT "contractor_document_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_document_request" ADD CONSTRAINT "contractor_document_request_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_document_request" ADD CONSTRAINT "contractor_document_request_tenant_id_contractor_id_fkey" FOREIGN KEY ("tenant_id", "contractor_id") REFERENCES "contractor"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A file belongs to exactly one record, now including a contractor's certificate.
ALTER TABLE record_attachment DROP CONSTRAINT record_attachment_parent_check;
ALTER TABLE record_attachment
  ADD CONSTRAINT record_attachment_parent_check
  CHECK (num_nonnulls(asset_id, request_id, work_order_id, compliance_certificate_id, inspection_id, contract_id, contractor_document_id) = 1);

-- What the database refuses, whatever the API sends.
ALTER TABLE "contractor"
  ADD CONSTRAINT contractor_required_valid CHECK (cardinality(required_documents) <= 20);
ALTER TABLE "contractor_document"
  ADD CONSTRAINT contractor_document_label_valid CHECK (length(label) BETWEEN 1 AND 120 AND length(type_key) BETWEEN 1 AND 40),
  ADD CONSTRAINT contractor_document_dates_valid CHECK (issued_on IS NULL OR expires_on IS NULL OR expires_on >= issued_on),
  ADD CONSTRAINT contractor_document_cover_valid CHECK (cover_minor IS NULL OR cover_minor BETWEEN 0 AND 2000000000);
ALTER TABLE "contractor_document_request"
  ADD CONSTRAINT contractor_document_request_label_valid CHECK (length(label) BETWEEN 1 AND 120);

-- Row-level security: one organisation sees only its own rows.
ALTER TABLE "contractor_document" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contractor_document_read ON "contractor_document" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_insert ON "contractor_document" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_update ON "contractor_document" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_delete ON "contractor_document" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "contractor_document_request" ENABLE ROW LEVEL SECURITY;
CREATE POLICY contractor_document_request_read ON "contractor_document_request" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_request_insert ON "contractor_document_request" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_request_update ON "contractor_document_request" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY contractor_document_request_delete ON "contractor_document_request" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

