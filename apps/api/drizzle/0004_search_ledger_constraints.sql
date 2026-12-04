ALTER TABLE "search_sessions"
  ADD CONSTRAINT "search_sessions_retry_owner_fk"
  FOREIGN KEY ("user_id", "retry_of_session_id")
  REFERENCES "search_sessions" ("user_id", "id")
  ON DELETE SET NULL ("retry_of_session_id");
--> statement-breakpoint
ALTER TABLE "search_candidates"
  ADD CONSTRAINT "search_candidates_accepted_attempt_fk"
  FOREIGN KEY ("id", "accepted_attempt_no")
  REFERENCES "search_attempts" ("candidate_id", "attempt_no")
  DEFERRABLE INITIALLY DEFERRED;
