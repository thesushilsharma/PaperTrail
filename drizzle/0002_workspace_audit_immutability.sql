-- Prevent tampering (UPDATE) on workspace_audit_events.
-- DELETE remains permitted only for explicit owner cleanup / GDPR removal.
CREATE OR REPLACE FUNCTION prevent_workspace_audit_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'workspace_audit_events rows are immutable and cannot be updated';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_workspace_audit_immutable ON workspace_audit_events;

CREATE TRIGGER trg_workspace_audit_immutable
BEFORE UPDATE ON workspace_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_workspace_audit_update();
