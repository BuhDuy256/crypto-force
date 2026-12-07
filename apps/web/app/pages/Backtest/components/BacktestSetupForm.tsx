import { useState, type ReactNode } from 'react';
import {
  backtestTimeframeSchema,
  createBacktestInputSchema,
  executableStrategyDefinitionSchema,
  marketPairSchema,
  type CreateBacktestInput,
  type StrategyLibraryItem,
} from '@crypto-force/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import { InfoTip } from './InfoTip';
import { formatBacktestPeriod, isDateAfterToday } from '~/utils/strategy-draft';

export interface BacktestFormValues {
  pair: z.infer<typeof marketPairSchema>;
  timeframe: z.infer<typeof backtestTimeframeSchema>;
  from: string;
  to: string;
  capitalUsd: number;
  strategyName: string;
  strategyId: string | null;
  feePercent: number;
  slippageBps: number;
  unsavedRules?: string[] | undefined;
  unsavedDefinition?: CreateBacktestInput['unsavedDefinition'];
}

export interface UnsavedStrategy {
  name: string;
  rules: string[];
  definition?: CreateBacktestInput['unsavedDefinition'];
}

const MA_CROSSOVER = 'MA Crossover';

function localTodayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${String(now.getFullYear())}-${month}-${day}`;
}

function createBacktestFormSchema(todayIsoDate: string) {
  return z
    .object({
      pair: marketPairSchema,
      timeframe: backtestTimeframeSchema,
      from: z.string().min(1, 'Pick a start date.'),
      to: z.string().min(1, 'Pick an end date.'),
      capitalUsd: z.number({ error: 'Enter at least 1 USD.' }).min(1, 'Enter at least 1 USD.'),
      strategyName: z.string().min(1, 'Choose a strategy.'),
      strategyId: z.string().nullable(),
      feePercent: z.number({ error: 'Use 0 to 1%.' }).min(0, 'Use 0 to 1%.').max(1, 'Use 0 to 1%.'),
      slippageBps: z
        .number({ error: 'Whole number, 0 to 100.' })
        .int('Whole number, 0 to 100.')
        .min(0, 'Whole number, 0 to 100.')
        .max(100, 'Whole number, 0 to 100.'),
      unsavedRules: z.array(z.string().min(1)).optional(),
      unsavedDefinition: z
        .custom<NonNullable<CreateBacktestInput['unsavedDefinition']>>(
          (value) => executableStrategyDefinitionSchema.safeParse(value).success,
        )
        .optional(),
    })
    .refine((value) => value.to > value.from, {
      path: ['to'],
      message: 'End date must be after the start date.',
    })
    .superRefine((value, context) => {
      if (value.to !== '' && isDateAfterToday(value.to, todayIsoDate)) {
        context.addIssue({
          code: 'custom',
          path: ['to'],
          message: 'End date cannot be in the future.',
        });
      }
    });
}

/** Creates the Backtest form with the shared date and numeric rules. */
export function useBacktestForm(defaultValues: BacktestFormValues) {
  const [resolver] = useState(() => zodResolver(createBacktestFormSchema(localTodayIsoDate())));

  return useForm<BacktestFormValues>({ resolver, defaultValues });
}

/** Removes the hidden unsaved rules when they do not belong to the selected strategy. */
export function toCreateBacktestInput(values: BacktestFormValues): CreateBacktestInput {
  const input: CreateBacktestInput = {
    pair: values.pair,
    timeframe: values.timeframe,
    from: values.from,
    to: values.to,
    capitalUsd: values.capitalUsd,
    strategyName: values.strategyName,
    strategyId: values.strategyId,
    feePercent: values.feePercent,
    slippageBps: values.slippageBps,
  };

  if (values.unsavedRules === undefined) return input;

  return {
    ...input,
    unsavedRules: values.unsavedRules,
    unsavedDefinition: values.unsavedDefinition,
  };
}

function FieldError({ id, message }: { id: string; message?: string | undefined }) {
  if (message === undefined) return null;

  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

function Field({
  label,
  htmlFor,
  children,
  className,
  explanation,
  tipAlign = 'start',
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
  explanation?: string;
  tipAlign?: 'start' | 'end';
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${className ?? ''}`}>
      <div className="flex h-5 items-center gap-1">
        <Label htmlFor={htmlFor}>{label}</Label>
        {explanation === undefined ? null : (
          <InfoTip label={label} explanation={explanation} align={tipAlign} />
        )}
      </div>
      {children}
    </div>
  );
}

interface StrategyOption {
  key: string;
  name: string;
  strategyId: string | null;
  label: string;
  rules: string[] | undefined;
}

interface BacktestSetupFormProps {
  form: UseFormReturn<BacktestFormValues>;
  strategies: StrategyLibraryItem[];
  unsavedStrategy: UnsavedStrategy | null;
  note: string | null;
  isStarting: boolean;
  onSubmit: (input: CreateBacktestInput) => void;
  onStrategyChange?: () => void;
}

export function BacktestSetupForm({
  form,
  strategies,
  unsavedStrategy,
  note,
  isStarting,
  onSubmit,
  onStrategyChange,
}: BacktestSetupFormProps) {
  const { errors } = form.formState;
  const strategyName = useWatch({ control: form.control, name: 'strategyName' });
  const strategyId = useWatch({ control: form.control, name: 'strategyId' });
  const from = useWatch({ control: form.control, name: 'from' });
  const to = useWatch({ control: form.control, name: 'to' });

  const options: StrategyOption[] = [
    {
      key: 'builtin',
      name: MA_CROSSOVER,
      strategyId: null,
      label: 'MA Crossover (built-in)',
      rules: undefined,
    },
    ...strategies.map((item) => ({
      key: `library:${item.id}`,
      name: item.name,
      strategyId: item.id,
      label: item.kind === 'composite' ? `${item.name} (composite)` : item.name,
      rules: undefined,
    })),
    ...(unsavedStrategy === null
      ? []
      : [
          {
            key: 'unsaved',
            name: unsavedStrategy.name,
            strategyId: null,
            label: `${unsavedStrategy.name} (unsaved)`,
            rules: unsavedStrategy.rules,
          },
        ]),
  ];

  const isUnsavedSelected =
    unsavedStrategy !== null &&
    strategyId === null &&
    strategyName !== MA_CROSSOVER &&
    strategyName === unsavedStrategy.name;
  const rawSelectedKey =
    strategyId === null
      ? isUnsavedSelected
        ? 'unsaved'
        : strategyName === ''
          ? ''
          : 'builtin'
      : `library:${strategyId}`;
  const selectedKey = options.some((option) => option.key === rawSelectedKey) ? rawSelectedKey : '';

  const fieldErrorCount = Object.keys(errors).filter((key) => key !== 'root').length;
  const period = formatBacktestPeriod(from, to);
  const showPeriod = period !== null && errors.from === undefined && errors.to === undefined;
  const todayIsoDate = localTodayIsoDate();

  function chooseStrategy(key: string): void {
    const option = options.find((entry) => entry.key === key);

    if (option === undefined) return;
    form.setValue('strategyName', option.name, { shouldValidate: true, shouldDirty: true });
    form.setValue('strategyId', option.strategyId, { shouldValidate: true, shouldDirty: true });
    form.setValue('unsavedRules', option.rules, { shouldDirty: true });
    form.setValue(
      'unsavedDefinition',
      key === 'unsaved' ? unsavedStrategy?.definition : undefined,
      {
        shouldDirty: true,
      },
    );
    onStrategyChange?.();
  }

  const submit = form.handleSubmit((values) => {
    const parsed = createBacktestInputSchema.safeParse(toCreateBacktestInput(values));

    if (!parsed.success) {
      form.setError('root', { message: 'Check the backtest setup and try again.' });

      return;
    }
    onSubmit(parsed.data);
  });

  return (
    <Card role="region" aria-labelledby="backtest-setup-heading" className="gap-4 py-4 sm:py-5">
      <CardHeader className="px-4 sm:px-5">
        <h2 id="backtest-setup-heading" className="text-base font-semibold">
          Backtest setup
        </h2>
      </CardHeader>
      <CardContent className="px-4 sm:px-5">
        <form
          aria-label="Backtest setup"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            void submit(event);
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Pair" htmlFor="backtest-pair">
              <Controller
                control={form.control}
                name="pair"
                render={({ field }) => (
                  <Select
                    name={field.name}
                    value={field.value}
                    disabled={field.disabled ?? false}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger
                      id="backtest-pair"
                      ref={field.ref}
                      className="h-9 w-full"
                      aria-invalid={errors.pair === undefined ? undefined : true}
                      aria-describedby={
                        errors.pair === undefined ? undefined : 'backtest-pair-error'
                      }
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Select pair" />
                    </SelectTrigger>
                    <SelectContent>
                      {marketPairSchema.options.map((pair) => (
                        <SelectItem key={pair} value={pair}>
                          {pair}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError id="backtest-pair-error" message={errors.pair?.message} />
            </Field>

            <Field label="Timeframe" htmlFor="backtest-timeframe">
              <Controller
                control={form.control}
                name="timeframe"
                render={({ field }) => (
                  <Select
                    name={field.name}
                    value={field.value}
                    disabled={field.disabled ?? false}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger
                      id="backtest-timeframe"
                      ref={field.ref}
                      className="h-9 w-full"
                      aria-invalid={errors.timeframe === undefined ? undefined : true}
                      aria-describedby={
                        errors.timeframe === undefined ? undefined : 'backtest-timeframe-error'
                      }
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Select timeframe" />
                    </SelectTrigger>
                    <SelectContent>
                      {backtestTimeframeSchema.options.map((timeframe) => (
                        <SelectItem key={timeframe} value={timeframe}>
                          {timeframe}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError id="backtest-timeframe-error" message={errors.timeframe?.message} />
            </Field>

            <Field label="From" htmlFor="backtest-from">
              <Input
                id="backtest-from"
                type="date"
                max={todayIsoDate}
                aria-invalid={errors.from === undefined ? undefined : true}
                aria-describedby={errors.from === undefined ? undefined : 'backtest-from-error'}
                {...form.register('from')}
              />
              <FieldError id="backtest-from-error" message={errors.from?.message} />
            </Field>

            <Field label="To" htmlFor="backtest-to">
              <Input
                id="backtest-to"
                type="date"
                max={todayIsoDate}
                aria-invalid={errors.to === undefined ? undefined : true}
                aria-describedby={errors.to === undefined ? undefined : 'backtest-to-error'}
                {...form.register('to')}
              />
              <FieldError id="backtest-to-error" message={errors.to?.message} />
            </Field>

            <Field label="Capital (USD)" htmlFor="backtest-capital">
              <Input
                id="backtest-capital"
                type="number"
                inputMode="decimal"
                min={1}
                step={1}
                className="tabular-nums"
                aria-invalid={errors.capitalUsd === undefined ? undefined : true}
                aria-describedby={
                  errors.capitalUsd === undefined ? undefined : 'backtest-capital-error'
                }
                {...form.register('capitalUsd', { valueAsNumber: true })}
              />
              <FieldError id="backtest-capital-error" message={errors.capitalUsd?.message} />
            </Field>

            <Field label="Strategy" htmlFor="backtest-strategy">
              <Controller
                control={form.control}
                name="strategyName"
                render={({ field }) => (
                  <Select
                    name={field.name}
                    value={selectedKey}
                    disabled={field.disabled ?? false}
                    onValueChange={(value) => {
                      chooseStrategy(value);
                    }}
                  >
                    <SelectTrigger
                      id="backtest-strategy"
                      ref={field.ref}
                      className="h-9 w-full"
                      aria-invalid={errors.strategyName === undefined ? undefined : true}
                      aria-describedby={
                        errors.strategyName === undefined ? undefined : 'backtest-strategy-error'
                      }
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Select strategy" />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((option) => (
                        <SelectItem key={option.key} value={option.key}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError id="backtest-strategy-error" message={errors.strategyName?.message} />
            </Field>

            <Field
              label="Fee (%)"
              explanation="Exchange trading fee charged on each entry and exit, as a percent of the trade size."
              htmlFor="backtest-fee"
            >
              <Input
                id="backtest-fee"
                type="number"
                inputMode="decimal"
                min={0}
                max={1}
                step={0.01}
                className="tabular-nums"
                aria-invalid={errors.feePercent === undefined ? undefined : true}
                aria-describedby={
                  errors.feePercent === undefined ? undefined : 'backtest-fee-error'
                }
                {...form.register('feePercent', { valueAsNumber: true })}
              />
              <FieldError id="backtest-fee-error" message={errors.feePercent?.message} />
            </Field>

            <Field
              label="Slippage (bps)"
              explanation="Expected gap between the signal price and the price you actually get. 1 bps = 0.01%."
              htmlFor="backtest-slippage"
              tipAlign="end"
            >
              <Input
                id="backtest-slippage"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                className="tabular-nums"
                aria-invalid={errors.slippageBps === undefined ? undefined : true}
                aria-describedby={
                  errors.slippageBps === undefined ? undefined : 'backtest-slippage-error'
                }
                {...form.register('slippageBps', { valueAsNumber: true })}
              />
              <FieldError id="backtest-slippage-error" message={errors.slippageBps?.message} />
            </Field>
          </div>

          {showPeriod ? (
            <p className="text-sm text-muted-foreground">
              Period: <span className="text-foreground tabular-nums">{period}</span>
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {note === null ? null : (
              <span
                role="status"
                className="max-w-full min-w-0 text-sm [overflow-wrap:anywhere] text-info"
              >
                {note}
              </span>
            )}
            {fieldErrorCount > 0 ? (
              <span role="alert" className="text-sm text-destructive">
                Fix {fieldErrorCount} field(s) above to run the backtest.
              </span>
            ) : null}
            {errors.root?.message === undefined ? null : (
              <span role="alert" className="text-sm text-destructive">
                {errors.root.message}
              </span>
            )}
            <Button
              type="submit"
              className="ml-auto min-w-40"
              disabled={isStarting || fieldErrorCount > 0}
            >
              {isStarting ? 'Starting…' : 'Run backtest'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
