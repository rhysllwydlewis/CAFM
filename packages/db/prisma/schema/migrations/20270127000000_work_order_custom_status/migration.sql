-- A saved workflow can add states, so the status is no longer limited to the built-in list.
-- It must still be a plain key; the API checks it against the workflow.
ALTER TABLE work_order DROP CONSTRAINT work_order_status_valid;
ALTER TABLE work_order
  ADD CONSTRAINT work_order_status_valid CHECK (status ~ '^[a-z][a-z0-9_]{0,39}$');
