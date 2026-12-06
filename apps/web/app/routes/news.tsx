import { NewsPage } from '~/pages/News/NewsPage';
import type { Route } from './+types/news';

export function meta(): Route.MetaDescriptors {
  return [{ title: 'News – Crypto Force' }];
}

export default function NewsRoute() {
  return <NewsPage />;
}
