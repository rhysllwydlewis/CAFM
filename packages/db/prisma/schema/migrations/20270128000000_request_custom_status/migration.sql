-- A saved workflow can add states, so a request's status is no longer limited to the built-in list.
-- It must still be a plain key; the API checks it against the workflow. 'merged' keeps its link rule.
ALTER TABLE service_request DROP CONSTRAINT service_request_status_valid;
ALTER TABLE service_request
  ADD CONSTRAINT service_request_status_valid CHECK (status ~ '^[a-z][a-z0-9_]{0,39}$');
