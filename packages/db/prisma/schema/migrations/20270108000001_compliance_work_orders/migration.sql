-- AlterTable
ALTER TABLE "work_order" ADD COLUMN     "compliance_due_on" DATE,
ADD COLUMN     "compliance_requirement_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "work_order_tenant_id_compliance_requirement_id_compliance_d_key" ON "work_order"("tenant_id", "compliance_requirement_id", "compliance_due_on");

-- AddForeignKey
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_tenant_id_compliance_requirement_id_fkey" FOREIGN KEY ("tenant_id", "compliance_requirement_id") REFERENCES "compliance_requirement"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A job raised from the compliance register has its own type.
ALTER TABLE "work_order" DROP CONSTRAINT work_order_type_valid;
ALTER TABLE "work_order"
  ADD CONSTRAINT work_order_type_valid CHECK (type IN ('reactive', 'ppm', 'project', 'inspection', 'compliance'));
