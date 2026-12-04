import type { UseFormReturn } from 'react-hook-form';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '~/components/ui/field';
import type { DiscoveryConfig } from '~/utils/discovery';

const limits = [
  { key: 'candidates', label: 'Candidates evaluated', min: 10, max: 10000, initial: 500 },
  { key: 'minutes', label: 'Search time (minutes)', min: 1, max: 1440, initial: 60 },
  { key: 'stagnant', label: 'Rounds without a better candidate', min: 1, max: 500, initial: 50 },
] as const;

export function SearchConfigCard({
  form,
  open,
  setOpen,
  locked,
}: {
  form: UseFormReturn<DiscoveryConfig>;
  open: boolean;
  setOpen: (value: boolean) => void;
  locked: boolean;
}) {
  const values = form.watch();

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Search configuration</h2>
        </CardTitle>
        <CardDescription>
          Set your search method and limits. You can update these between runs.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {values.method} ·{' '}
            {limits
              .filter((l) => values[l.key] !== null)
              .map((l) => `${values[l.key]} ${l.label.toLowerCase()}`)
              .join(' · ') || 'No stop conditions'}
          </p>
          <Button
            type="button"
            variant="outline"
            aria-expanded={open}
            aria-controls="discovery-settings"
            onClick={() => {
              setOpen(!open);
            }}
          >
            Search settings
          </Button>
        </div>
        <div id="discovery-settings" hidden={!open}>
          {locked && (
            <p className="mb-4 text-sm text-muted-foreground">
              Settings are locked while this search is in progress. Stop it to change them.
            </p>
          )}
          <FieldSet disabled={locked}>
            <FieldSet>
              <FieldLegend>Search method</FieldLegend>
              <FieldGroup className="grid gap-4 sm:grid-cols-3">
                {(
                  [
                    ['random', 'Random', 'Sample combinations and parameters at random.'],
                    [
                      'domain',
                      'Domain-guided',
                      'Combine complementary strategy groups using domain rules.',
                    ],
                    [
                      'genetic',
                      'Genetic',
                      'Evolve candidates from the strongest previous generation.',
                    ],
                  ] as const
                ).map(([value, label, description]) => (
                  <Field key={value}>
                    <FieldLabel className="min-h-11">
                      <input type="radio" value={value} {...form.register('method')} />
                      {label}
                    </FieldLabel>
                    <p className="text-sm text-muted-foreground">{description}</p>
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
            <FieldSet>
              <FieldLegend>Stop when any of these is reached</FieldLegend>
              <FieldGroup className="grid gap-4 sm:grid-cols-3">
                {limits.map((limit) => {
                  const error = form.formState.errors[limit.key]?.message;

                  return (
                    <Field key={limit.key} data-invalid={Boolean(error)}>
                      <FieldLabel className="min-h-11">
                        <input
                          id={`enable-${limit.key}`}
                          type="checkbox"
                          checked={values[limit.key] !== null}
                          onChange={(event) => {
                            form.setValue(limit.key, event.target.checked ? limit.initial : null, {
                              shouldValidate: true,
                            });
                          }}
                        />
                        {limit.label}
                      </FieldLabel>
                      <Input
                        type="number"
                        aria-label={limit.label}
                        min={limit.min}
                        max={limit.max}
                        step={1}
                        disabled={values[limit.key] === null}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? `${limit.key}-error` : undefined}
                        {...form.register(limit.key, {
                          setValueAs: (value: string | number | null) =>
                            value === null ? null : Number(value),
                        })}
                      />
                      {error && (
                        <p
                          id={`${limit.key}-error`}
                          role="alert"
                          className="text-sm text-destructive"
                        >
                          {error}
                        </p>
                      )}
                    </Field>
                  );
                })}
              </FieldGroup>
            </FieldSet>
          </FieldSet>
        </div>
      </CardContent>
    </Card>
  );
}
