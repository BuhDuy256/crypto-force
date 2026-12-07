import { destinationLabel } from '~/utils/auth-redirect';

/** Main tabs of the App header, in display order (docs/design/prototype/docs/requirements/workspace.md, App header). */
export const WORKSPACE_TABS = ['/realtime', '/strategy', '/discovery', '/backtest', '/news'].map(
  (to) => ({ to, label: destinationLabel(to) }),
);

export function isTabActive(to: string, pathname: string): boolean {
  if (to === '/strategy') {
    return pathname === '/strategy' || pathname === '/library' || pathname === '/composite';
  }

  return pathname === to;
}
