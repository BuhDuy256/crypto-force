-- Terminal transition for a Search session. The caller holds the session row lock.
-- Returns the notification event id, or NULL when the session is already terminal.
CREATE OR REPLACE FUNCTION search_finish_session(
  p_session_id uuid,
  p_status text,
  p_reasons jsonb,
  p_failure_code text
) RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id text;
  v_current_status text;
  v_event_id uuid := gen_random_uuid();
  v_event_revision bigint;
  v_now timestamptz := statement_timestamp();
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('completed', 'stopped', 'failed') THEN
    RAISE EXCEPTION 'Invalid terminal Search session status: %', p_status;
  END IF;

  SELECT user_id, status INTO v_user_id, v_current_status
  FROM search_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_current_status NOT IN ('running', 'pausing', 'paused') THEN
    RETURN NULL;
  END IF;

  UPDATE search_sessions SET
    status = p_status,
    activity = NULL,
    active_ms = active_ms + CASE
      WHEN active_since IS NULL THEN 0
      ELSE GREATEST(0, floor(extract(epoch FROM (v_now - active_since)) * 1000))::bigint
    END,
    active_since = NULL,
    paused_at = NULL,
    paused_expires_at = NULL,
    coordinator_id = NULL,
    lease_until = NULL,
    infra_retry_at = NULL,
    ended_at = v_now,
    expires_at = v_now + interval '30 days',
    stop_reasons_json = p_reasons,
    failure_code = p_failure_code,
    command_revision = command_revision + 1,
    event_revision = event_revision + 1,
    coordinator_epoch = coordinator_epoch + 1,
    reserved_count = 0
  WHERE id = p_session_id
  RETURNING event_revision INTO v_event_revision;

  UPDATE search_candidates
  SET state = 'discarded', budget_reserved = false
  WHERE session_id = p_session_id AND state IN ('pending', 'completed');

  UPDATE search_attempts a
  SET state = 'cancelled'
  FROM search_candidates c
  WHERE a.candidate_id = c.id AND c.session_id = p_session_id AND a.state = 'pending';

  UPDATE search_snapshots s
  SET input_state = 'failed'
  FROM search_sessions ss
  WHERE ss.id = p_session_id AND s.id = ss.snapshot_id AND s.input_state = 'loading';

  UPDATE search_dispatch
  SET state = 'cancelled'
  WHERE session_id = p_session_id AND state IN ('pending', 'claimed');

  INSERT INTO search_notifications
    (session_id, user_id, event_id, terminal_status, event_revision)
  VALUES
    (p_session_id, v_user_id, v_event_id, p_status, v_event_revision)
  ON CONFLICT DO NOTHING;

  INSERT INTO search_dispatch (session_id, kind, dedup_key, state)
  VALUES (p_session_id, 'notify', 'notify:' || p_session_id::text, 'pending')
  ON CONFLICT (dedup_key) DO NOTHING;

  RETURN v_event_id;
END;
$$;