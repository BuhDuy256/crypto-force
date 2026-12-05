import type { UseFormReturn } from 'react-hook-form';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '~/components/ui/field';

import type { z } from 'zod';
import type { searchPreflightRequestSchema } from '@crypto-force/shared';
import { replaceSearchBlock } from '~/utils/discovery';

type SearchFormValues = z.infer<typeof searchPreflightRequestSchema>;

export function SearchSettingsForm({
  form,
  locked,
  onEdit,
}: {
  form: UseFormReturn<SearchFormValues>;
  locked: boolean;
  onEdit: () => void;
}) {
  const values = form.watch();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Search settings</CardTitle>
        <CardDescription>Inspect the settings before previewing your search.</CardDescription>
      </CardHeader>
      <CardContent onChange={onEdit}>
        <FieldSet disabled={locked}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="search-method">Search method</FieldLabel>
              <select id="search-method" {...form.register('configuration.method')}>
                <option value="random">Random</option>
                <option value="domain_guided">Domain-guided</option>
                <option disabled>Genetic (not supported)</option>
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="search-seed">Seed</FieldLabel>
              <Input
                id="search-seed"
                type="number"
                {...form.register('configuration.seed', { valueAsNumber: true })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="search-top-k">Top-K</FieldLabel>
              <Input
                id="search-top-k"
                type="number"
                {...form.register('configuration.topK', { valueAsNumber: true })}
              />
            </Field>
          </FieldGroup>
          <details>
            <summary>Stop conditions</summary>
            <FieldGroup>
              {(['candidates', 'timeMinutes', 'stagnantRounds'] as const).map((key) => (
                <Field key={key}>
                  <FieldLabel>
                    <input
                      type="checkbox"
                      checked={values.configuration.stopConditions[key] !== null}
                      onChange={(event) => {
                        form.setValue(
                          `configuration.stopConditions.${key}`,
                          event.target.checked ? (key === 'candidates' ? 500 : 60) : null,
                          { shouldValidate: true },
                        );
                        onEdit();
                      }}
                    />
                    {key}
                  </FieldLabel>
                  <Input
                    aria-label={key}
                    type="number"
                    disabled={values.configuration.stopConditions[key] === null}
                    {...form.register(`configuration.stopConditions.${key}`, {
                      setValueAs: (value: unknown) =>
                        value === null || value === '' ? null : Number(value),
                    })}
                  />
                </Field>
              ))}
            </FieldGroup>
          </details>
          <details>
            <summary>Blocks and parameter grids</summary>
            <FieldGroup>
              {(['ma_crossover', 'rsi', 'bollinger_bands', 'support_resistance'] as const).map(
                (kind) => (
                  <Field key={kind}>
                    <FieldLabel>
                      <input
                        type="checkbox"
                        checked={values.configuration.space.blocks.some(
                          (block) => block.kind === kind,
                        )}
                        onChange={(event) => {
                          form.setValue(
                            'configuration',
                            replaceSearchBlock(values.configuration, kind, event.target.checked),
                            { shouldValidate: true },
                          );
                          onEdit();
                        }}
                      />
                      {kind}
                    </FieldLabel>
                  </Field>
                ),
              )}
              {values.configuration.space.blocks.map((block, index) => (
                <FieldSet key={block.kind}>
                  <FieldLegend>{block.kind}</FieldLegend>
                  {Object.entries<readonly (number | string)[]>(block.parameters).map(
                    ([key, grid]) => (
                      <Field key={key}>
                        <FieldLabel>
                          {key}
                          <Input
                            aria-label={`${block.kind} ${key}`}
                            value={grid.join(', ')}
                            onChange={(event) => {
                              const numeric = typeof grid[0] === 'number';
                              const next = event.target.value
                                .split(',')
                                .map((value) => (numeric ? Number(value.trim()) : value.trim()));
                              const blocks = structuredClone(
                                form.getValues('configuration.space.blocks'),
                              );
                              const current = blocks[index];

                              if (current) {
                                Object.assign(current.parameters, { [key]: next });
                                form.setValue('configuration.space.blocks', blocks, {
                                  shouldValidate: true,
                                });
                              }
                              onEdit();
                            }}
                          />
                        </FieldLabel>
                      </Field>
                    ),
                  )}
                </FieldSet>
              ))}
            </FieldGroup>
          </details>
          <details>
            <summary>Votes and fixed risk</summary>
            <FieldGroup>
              {(['majority', 'weighted'] as const).map((method) => (
                <Field key={method}>
                  <FieldLabel>
                    <input
                      type="checkbox"
                      checked={values.configuration.space.voteMethods.includes(method)}
                      onChange={(event) => {
                        const votes = form
                          .getValues('configuration.space.voteMethods')
                          .filter((item) => item !== method);

                        form.setValue(
                          'configuration.space.voteMethods',
                          event.target.checked ? [...votes, method] : votes,
                          { shouldValidate: true },
                        );
                        onEdit();
                      }}
                    />
                    {method}
                  </FieldLabel>
                </Field>
              ))}
              <Field>
                <FieldLabel>
                  <input
                    type="checkbox"
                    {...form.register('configuration.space.risk.allowShort')}
                  />
                  Allow short
                </FieldLabel>
              </Field>
              {(['stopLossPercent', 'takeProfitPercent'] as const).map((key) => (
                <Field key={key}>
                  <FieldLabel>
                    {key}
                    <Input
                      aria-label={key}
                      type="number"
                      step="any"
                      {...form.register(`configuration.space.risk.${key}`, {
                        setValueAs: (value: unknown) =>
                          value === '' || value === null ? null : Number(value),
                      })}
                    />
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </details>
          <details open>
            <summary>Evaluation</summary>
            <FieldGroup>
              {(
                [
                  'pair',
                  'timeframe',
                  'from',
                  'to',
                  'capitalUsd',
                  'feePercent',
                  'slippageBps',
                ] as const
              ).map((key) => (
                <Field key={key}>
                  <FieldLabel>
                    {key}
                    <Input
                      aria-label={key}
                      type={
                        key === 'from' || key === 'to'
                          ? 'date'
                          : ['capitalUsd', 'feePercent', 'slippageBps'].includes(key)
                            ? 'number'
                            : 'text'
                      }
                      {...form.register(
                        `evaluation.${key}`,
                        ['capitalUsd', 'feePercent', 'slippageBps'].includes(key)
                          ? { valueAsNumber: true }
                          : {},
                      )}
                    />
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </details>
        </FieldSet>
      </CardContent>
    </Card>
  );
}
