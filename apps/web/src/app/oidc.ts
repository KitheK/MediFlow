import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts';

export type SignInManager = Pick<
  UserManager,
  'signinRedirect' | 'signinRedirectCallback' | 'removeUser' | 'signoutRedirect'
>;

export const createManager = (): UserManager =>
  new UserManager({
    authority: import.meta.env.VITE_OIDC_AUTHORITY ?? `${window.location.origin}/realms/mediflow`,
    client_id: import.meta.env.VITE_OIDC_CLIENT_ID ?? 'mediflow-web',
    redirect_uri: `${window.location.origin}/auth/callback`,
    post_logout_redirect_uri: `${window.location.origin}/login`,
    response_type: 'code',
    scope: 'openid profile',
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
  });
