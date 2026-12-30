import { useCallback, useEffect, useState } from 'react';

export type AppTab = 'dashboard' | 'documents' | 'calculator' | 'clients' | 'profile' | 'account';
export type AuthMode = 'login' | 'register' | 'reset';

const VALID_TABS: readonly AppTab[] = ['dashboard', 'documents', 'calculator', 'clients', 'profile', 'account'];

export function navigateTo(path: string, replace = false): void {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (`${window.location.pathname}${window.location.search}` === normalized) {
    return;
  }
  if (replace) {
    window.history.replaceState(null, '', normalized);
  } else {
    window.history.pushState(null, '', normalized);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function parseTabFromPath(pathname: string): AppTab {
  const segment = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] as AppTab;
  return VALID_TABS.includes(segment) ? segment : 'documents';
}

export function parseAuthFromLocation(pathname: string, search: string): {
  mode: AuthMode;
  email: string;
  token: string;
} {
  const segment = pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
  const params = new URLSearchParams(search);
  const email = params.get('email') || '';
  const token = params.get('token') || '';

  if (segment === 'reset-password' || token) {
    return { mode: 'reset', email, token };
  }
  if (segment === 'register') {
    return { mode: 'register', email, token: '' };
  }
  return { mode: 'login', email, token: '' };
}

export function useLocationSync() {
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    const onPopState = () => {
      setLoc({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string, replace = false) => {
    navigateTo(path, replace);
  }, []);

  return {
    pathname: loc.pathname,
    search: loc.search,
    tab: parseTabFromPath(loc.pathname),
    auth: parseAuthFromLocation(loc.pathname, loc.search),
    navigate,
  };
}
