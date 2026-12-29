import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
} from '@tanstack/react-router';
import { Messages } from '@vyoh/ui/message';
import { ArtifactPage, artifactQuery, versionOf, versionQuery } from './artifact.tsx';
import { Broken, NotFound, Waiting } from './instead.tsx';
import { cameInQuery, keysQuery } from './key-queries.ts';
import { ListPage, listQuery, overviewQuery, searchOf } from './list.tsx';
import { RemovedPage, removedFoldersQuery, removedQuery } from './removed.tsx';

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <Outlet />
      <Messages close="Close" />
    </>
  ),
  notFoundComponent: NotFound,
});

// Each loader starts the request as soon as the address matches, before React renders.
// Not awaited: the pages show their own waiting and error states.
const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: searchOf,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchInfiniteQuery(listQuery(deps));
    void context.queryClient.prefetchQuery(overviewQuery);
  },
  component: ListPage,
});

const artifactRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/a/$id',
  validateSearch: versionOf,
  loaderDeps: ({ search }) => search,
  loader: ({ context, params: { id }, deps: { version } }) => {
    void context.queryClient.prefetchQuery(artifactQuery(id));
    if (version) void context.queryClient.prefetchQuery(versionQuery(id, version));
  },
  component: ArtifactPage,
});

const removedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/removed',
  loader: ({ context }) => {
    void context.queryClient.prefetchInfiniteQuery(removedQuery);
    void context.queryClient.prefetchQuery(removedFoldersQuery);
  },
  component: RemovedPage,
});

// Few visits get to the keys, so the others do not load their pages.
const keysRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/keys',
  loader: ({ context }) => void context.queryClient.prefetchQuery(keysQuery),
  component: lazyRouteComponent(() => import('./keys.tsx'), 'KeysPage'),
});

const keyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/keys/$id',
  loader: ({ context, params: { id } }) => {
    void context.queryClient.prefetchQuery(keysQuery);
    void context.queryClient.prefetchInfiniteQuery(cameInQuery(id));
  },
  component: lazyRouteComponent(() => import('./key.tsx'), 'KeyPage'),
});

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree: rootRoute.addChildren([listRoute, artifactRoute, removedRoute, keysRoute, keyRoute]),
    context: { queryClient },
    // Asks for what a page needs once the mouse is on its link. How long an answer stays
    // good is for the query client alone, so the router keeps none itself.
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    // Going back leads to the same place on the page.
    scrollRestoration: true,
    defaultPendingComponent: Waiting,
    defaultErrorComponent: Broken,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
