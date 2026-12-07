CREATE OR REPLACE FUNCTION search_fence_deleted_user() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM search_capacity WHERE id = true FOR UPDATE;
  PERFORM user_id FROM search_account_schedule WHERE user_id = OLD.id FOR UPDATE;
  PERFORM id FROM search_sessions WHERE user_id = OLD.id ORDER BY id FOR UPDATE;
  PERFORM id FROM search_snapshots WHERE user_id = OLD.id ORDER BY id FOR UPDATE;
  PERFORM id FROM search_candidates WHERE user_id = OLD.id ORDER BY id FOR UPDATE;
  PERFORM a.candidate_id FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
    WHERE c.user_id = OLD.id ORDER BY a.candidate_id, a.attempt_no FOR UPDATE OF a;
  PERFORM p.id FROM search_permits p WHERE p.session_id IN
    (SELECT id FROM search_sessions WHERE user_id = OLD.id) ORDER BY p.id FOR UPDATE;

  UPDATE search_sessions SET coordinator_epoch = coordinator_epoch + 1,
    command_revision = command_revision + 1, coordinator_id = NULL, lease_until = NULL
    WHERE user_id = OLD.id;
  UPDATE search_dispatch SET state = 'cancelled' WHERE session_id IN
    (SELECT id FROM search_sessions WHERE user_id = OLD.id) AND state IN ('pending', 'claimed');
  UPDATE search_permits SET
    state = CASE WHEN state = 'held' THEN 'quarantined' ELSE state END,
    quarantined_at = CASE WHEN state = 'held' THEN statement_timestamp() ELSE quarantined_at END,
    owner_account_digest = NULL, session_id = NULL, candidate_id = NULL, attempt_no = NULL
    WHERE session_id IN (SELECT id FROM search_sessions WHERE user_id = OLD.id);
  UPDATE search_operations SET state = 'expired' WHERE user_id = OLD.id;
  DELETE FROM search_sessions WHERE user_id = OLD.id;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER search_fence_deleted_user_before_delete
BEFORE DELETE ON "user" FOR EACH ROW EXECUTE FUNCTION search_fence_deleted_user();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION search_cleanup_expired(p_limit integer, p_protected_digest text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_owner text;
  v_session record;
  v_deleted integer := 0;
  v_age_ms bigint;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'SEARCH_CLEANUP_INVALID_LIMIT';
  END IF;
  SELECT GREATEST(0, floor(extract(epoch FROM (statement_timestamp() - min(expires_at))) * 1000))::bigint
    INTO v_age_ms FROM search_sessions WHERE expires_at <= statement_timestamp();
  RAISE LOG 'SEARCH_CLEANUP_OVERDUE oldest_expired_age_ms=%', COALESCE(v_age_ms, 0);

  FOR v_owner IN SELECT u.id FROM "user" u WHERE EXISTS
    (SELECT 1 FROM search_sessions s WHERE s.user_id = u.id AND
      (s.expires_at <= statement_timestamp() OR
       s.status = 'paused' AND s.paused_expires_at <= statement_timestamp()))
    ORDER BY u.id FOR KEY SHARE OF u SKIP LOCKED
  LOOP
    PERFORM id FROM search_capacity WHERE id = true FOR UPDATE;
    PERFORM user_id FROM search_account_schedule WHERE user_id = v_owner FOR UPDATE;
    PERFORM id FROM search_sessions WHERE user_id = v_owner ORDER BY id FOR UPDATE;
    PERFORM id FROM search_snapshots WHERE user_id = v_owner ORDER BY id FOR UPDATE;
    PERFORM id FROM search_candidates WHERE user_id = v_owner ORDER BY id FOR UPDATE;
    PERFORM a.candidate_id FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
      WHERE c.user_id = v_owner ORDER BY a.candidate_id, a.attempt_no FOR UPDATE OF a;
    PERFORM p.id FROM search_permits p WHERE p.session_id IN
      (SELECT id FROM search_sessions WHERE user_id = v_owner) ORDER BY p.id FOR UPDATE;

    FOR v_session IN SELECT id FROM search_sessions WHERE user_id = v_owner
      AND status = 'paused' AND paused_expires_at <= statement_timestamp() ORDER BY id
    LOOP
      PERFORM search_finish_session(v_session.id, 'failed', '[]'::jsonb, 'PAUSED_EXPIRED');
    END LOOP;

    FOR v_session IN SELECT id, snapshot_id FROM search_sessions WHERE user_id = v_owner
      AND status IN ('completed', 'stopped', 'failed') AND expires_at <= statement_timestamp()
      ORDER BY id LIMIT p_limit - v_deleted
    LOOP
      UPDATE search_operations SET state = 'expired' WHERE session_id = v_session.id;
      UPDATE search_permits SET
        state = CASE WHEN state = 'held' THEN 'quarantined' ELSE state END,
        quarantined_at = CASE WHEN state = 'held' THEN statement_timestamp() ELSE quarantined_at END,
        owner_account_digest = NULL, session_id = NULL, candidate_id = NULL, attempt_no = NULL
        WHERE session_id = v_session.id;
      DELETE FROM search_sessions WHERE id = v_session.id;
      DELETE FROM search_snapshots snap WHERE snap.id = v_session.snapshot_id
        AND NOT EXISTS (SELECT 1 FROM search_sessions s WHERE s.snapshot_id = snap.id);
      v_deleted := v_deleted + 1;
    END LOOP;
    EXIT WHEN v_deleted >= p_limit;
  END LOOP;

  IF p_protected_digest IS NOT NULL THEN
    DELETE FROM search_engine_artifacts a WHERE a.digest <> p_protected_digest
      AND NOT EXISTS (SELECT 1 FROM search_snapshots snap WHERE snap.build_digest = a.digest);
  END IF;
  RETURN v_deleted;
END;
$$;