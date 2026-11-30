-- AlterTable
ALTER TABLE "record_attachment" ADD COLUMN     "compliance_certificate_id" UUID;

-- CreateIndex
CREATE INDEX "record_attachment_tenant_id_compliance_certificate_id_creat_idx" ON "record_attachment"("tenant_id", "compliance_certificate_id", "created_at");

-- AddForeignKey
ALTER TABLE "record_attachment" ADD CONSTRAINT "record_attachment_tenant_id_compliance_certificate_id_fkey" FOREIGN KEY ("tenant_id", "compliance_certificate_id") REFERENCES "compliance_certificate"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A file belongs to exactly one record, now including a compliance certificate.
ALTER TABLE record_attachment DROP CONSTRAINT record_attachment_parent_check;
ALTER TABLE record_attachment
  ADD CONSTRAINT record_attachment_parent_check
  CHECK (num_nonnulls(asset_id, request_id, work_order_id, compliance_certificate_id) = 1);
