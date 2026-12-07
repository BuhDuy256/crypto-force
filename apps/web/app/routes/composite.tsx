import { CompositeBuilderPage } from '~/pages/CompositeBuilder/CompositeBuilderPage';
import type { Route } from './+types/composite';

export function meta(): Route.MetaDescriptors {
  return [{ title: 'Composite builder – Crypto Force' }];
}

export default function CompositeRoute() {
  return <CompositeBuilderPage />;
}
