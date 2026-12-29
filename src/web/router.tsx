import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { Messages } from '@vyoh/ui/message';
import { ArtifactPage, artifactQuery } from './artifact.tsx';
import { Broken, NotFound, Waiting } from './instead.tsx';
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
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(artifactQuery(params.id));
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

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree: rootRoute.addChildren([listRoute, artifactRoute, removedRoute]),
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
