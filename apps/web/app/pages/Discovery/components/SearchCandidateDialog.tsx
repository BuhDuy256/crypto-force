import { searchSaveRequestSchema } from '@crypto-force/shared';
import { useState } from 'react';
import type {
  SearchCandidateDetail,
  SearchAuditResponse,
  SearchAttemptPage,
} from '@crypto-force/shared';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '~/components/ui/dialog';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Field, FieldLabel } from '~/components/ui/field';

export function SearchCandidateDialog({
  candidate,
  onClose,
  onSave,
  onRetest,
  disabled,
  audit,
  attempts,
  onNextAudit,
  onNextAttempts,
  savedName,
}: {
  candidate: SearchCandidateDetail | null;
  onClose: () => void;
  onSave: (name: string) => void;
  onRetest: () => void;
  disabled: boolean;
  audit: SearchAuditResponse | undefined;
  attempts: SearchAttemptPage | undefined;
  onNextAudit: () => void;
  onNextAttempts: () => void;
  savedName: string | null;
}) {
  const [name, setName] = useState('');

  return (
    <Dialog
      open={candidate !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Search candidate</DialogTitle>
          <DialogDescription>Retained candidate definition and results.</DialogDescription>
        </DialogHeader>
        {candidate && (
          <>
            <p>
              {candidate.id} · {candidate.state}
            </p>
            <pre className="max-h-64 overflow-auto">
              {JSON.stringify(candidate.definition, null, 2)}
            </pre>
            <Field>
              <FieldLabel htmlFor="candidate-save-name">Strategy name</FieldLabel>
              <Input
                id="candidate-save-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </Field>
            {savedName && (
              <p>
                Saved {savedName}. <a href="/library">Open Library</a>
              </p>
            )}
            <Button
              disabled={
                disabled ||
                candidate.state !== 'accepted_success' ||
                !searchSaveRequestSchema.safeParse({ name }).success
              }
              onClick={() => {
                onSave(name);
              }}
            >
              Save to Library
            </Button>

            <Button
              disabled={disabled || candidate.state !== 'accepted_success'}
              onClick={onRetest}
            >
              Re-test
            </Button>
            <details>
              <summary>Audit page</summary>
              <pre>{JSON.stringify(audit?.candidates.items, null, 2)}</pre>
              <Button disabled={!audit?.candidates.nextCursor} onClick={onNextAudit}>
                Next audit page
              </Button>
            </details>
            <details>
              <summary>Attempts</summary>
              <pre>{JSON.stringify(attempts?.items, null, 2)}</pre>
              <Button disabled={!attempts?.nextCursor} onClick={onNextAttempts}>
                Next attempts page
              </Button>
            </details>
            <a
              href={`/api/search/sessions/${candidate.sessionId}/audit?atEventRevision=${candidate.eventRevision}`}
            >
              Download audit
            </a>
            <a href={`/api/search/sessions/${candidate.sessionId}/candles`}>Download candles</a>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
