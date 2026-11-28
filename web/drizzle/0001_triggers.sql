-- Live updates for the staff dashboard (replaces Supabase Realtime):
-- every INSERT/UPDATE on tickets sends NOTIFY 'tickets' with a small JSON payload.
-- The app LISTENs once and fans the events out to logged-in staff over Server-Sent Events.
CREATE OR REPLACE FUNCTION tickets_touch_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER tickets_touch_updated_at
  BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION tickets_touch_updated_at();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tickets_notify() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify(
    'tickets',
    json_build_object(
      'op', TG_OP,
      'id', NEW.id,
      'ticketNo', NEW.ticket_no,
      'status', NEW.status,
      'urgency', NEW.urgency,
      'department', NEW.department
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER tickets_notify
  AFTER INSERT OR UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION tickets_notify();
