import { useState, type JSX } from 'react';
import type { CompositeInput } from '@crypto-force/shared';
import { Link } from 'react-router';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { CompositeBuilderForm } from './components/CompositeBuilderForm';

type Block = CompositeInput['blocks'][number];

interface BuilderState {
  blocks: CompositeInput['blocks'];
  voteMethod: CompositeInput['voteMethod'];
  weights: Record<Block, number>;
}

const INITIAL_BLOCKS: CompositeInput['blocks'] = ['MA', 'RSI', 'Support / Resistance'];

const INITIAL_WEIGHTS: Record<Block, number> = {
  MA: 0.4,
  RSI: 0.3,
  'Bollinger Bands': 0.3,
  'Support / Resistance': 0.3,
};

export function CompositeBuilderPage(): JSX.Element {
  const [state, setState] = useState<BuilderState>(() => ({
    blocks: [...INITIAL_BLOCKS],
    voteMethod: 'weighted',
    weights: { ...INITIAL_WEIGHTS },
  }));

  const value: CompositeInput = {
    blocks: [...state.blocks],
    voteMethod: state.voteMethod,
    weights: state.blocks.map((block) => state.weights[block]),
  };

  function handleChange(next: CompositeInput): void {
    setState((current) => {
      const weights = { ...current.weights };
      next.blocks.forEach((block, index) => {
        if (!current.blocks.includes(block)) return;
        const weight = next.weights[index];
        if (weight !== undefined) weights[block] = weight;
      });
      return {
        blocks: [...next.blocks],
        voteMethod: next.voteMethod,
        weights,
      };
    });
  }

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto flex flex-col gap-1">
          <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link to="/strategy" className="font-semibold">
                  Strategy Engine
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">Composite builder</li>
            </ol>
          </nav>
          <h1 className="text-3xl font-semibold tracking-tight">Composite builder</h1>
          <p className="text-sm text-muted-foreground">
            Combine signal sources and adjust how they contribute to a candidate strategy.
          </p>
        </div>
        <Link to="/library" className="text-sm font-semibold">
          Strategy library
        </Link>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-6">
          <CompositeBuilderForm value={value} onChange={handleChange} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" size="lg" className="flex-1" disabled>
              Save composite
            </Button>
            <Button type="button" size="lg" variant="outline" className="flex-1" disabled>
              Backtest now
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
