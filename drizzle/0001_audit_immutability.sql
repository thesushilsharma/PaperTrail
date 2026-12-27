-- Enforces database-level immutability on audit_events rows.
-- Rows may only be appended; UPDATE attempts raise an exception.
CREATE OR REPLACE FUNCTION prevent_audit_events_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events rows are immutable and cannot be modified';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;

CREATE TRIGGER trg_audit_events_immutable
BEFORE UPDATE ON audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_events_update();
