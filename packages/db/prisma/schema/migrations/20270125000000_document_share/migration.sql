-- CreateTable
CREATE TABLE "document_share" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "recipient" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "last_download_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_share_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_share_token_hash_key" ON "document_share"("token_hash");

-- CreateIndex
CREATE INDEX "document_share_tenant_id_document_id_created_at_idx" ON "document_share"("tenant_id", "document_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_share_tenant_id_id_key" ON "document_share"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "document_share" ADD CONSTRAINT "document_share_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_share" ADD CONSTRAINT "document_share_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "document"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS: separate read and write policies, as for every tenant-owned table.
ALTER TABLE "document_share" ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_share_read ON "document_share" FOR SELECT
  USING (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_share_insert ON "document_share" FOR INSERT
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_share_update ON "document_share" FOR UPDATE
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
CREATE POLICY document_share_delete ON "document_share" FOR DELETE
  USING (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE document_share
  ADD CONSTRAINT document_share_recipient_valid CHECK (length(btrim(recipient)) > 0 AND length(recipient) <= 200),
  ADD CONSTRAINT document_share_expiry_valid CHECK (expires_at > created_at),
  ADD CONSTRAINT document_share_downloads_valid CHECK (download_count >= 0);

-- The tenant and id for one exact token hash, so the public link can continue inside the right organisation.
CREATE FUNCTION find_document_share(hash text)
RETURNS TABLE (id uuid, tenant_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT id, tenant_id FROM "document_share" WHERE token_hash = hash;
$$;
REVOKE ALL ON FUNCTION find_document_share(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_document_share(text) TO cafm_app;

-- Existing organisations keep their stored role permissions, so give the built-in roles the new one.
UPDATE "role"
SET permissions = array_append(permissions, 'documents.share'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'documents.share' = ANY(permissions);
