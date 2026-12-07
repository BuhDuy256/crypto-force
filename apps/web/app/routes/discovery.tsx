import { DiscoveryPage } from '~/pages/Discovery/DiscoveryPage';
import type { Route } from './+types/discovery';

export function meta(): Route.MetaDescriptors {
  return [{ title: 'Discovery – Crypto Force' }];
}

export default function DiscoveryRoute() {
  return <DiscoveryPage />;
}
