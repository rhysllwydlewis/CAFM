-- AlterTable
ALTER TABLE "inspection_template" ADD COLUMN     "draft" JSONB,
ADD COLUMN     "draft_saved_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "record_attachment" ADD COLUMN     "inspection_id" UUID,
ADD COLUMN     "inspection_item_key" TEXT;

-- CreateIndex
CREATE INDEX "record_attachment_tenant_id_inspection_id_inspection_item_k_idx" ON "record_attachment"("tenant_id", "inspection_id", "inspection_item_key", "created_at");

-- AddForeignKey
ALTER TABLE "record_attachment" ADD CONSTRAINT "record_attachment_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspection"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A file belongs to exactly one record, now including an inspection, where it also names the question it answers.
ALTER TABLE record_attachment DROP CONSTRAINT record_attachment_parent_check;
ALTER TABLE record_attachment
  ADD CONSTRAINT record_attachment_parent_check
  CHECK (num_nonnulls(asset_id, request_id, work_order_id, compliance_certificate_id, inspection_id) = 1),
  ADD CONSTRAINT record_attachment_inspection_item_check
  CHECK ((inspection_id IS NULL) = (inspection_item_key IS NULL) AND (inspection_item_key IS NULL OR length(inspection_item_key) <= 40));
