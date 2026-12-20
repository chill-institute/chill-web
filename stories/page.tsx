import type { ReactNode } from "react";
import { AuthProvider } from "@/auth/auth";
import { ChillApiProvider } from "@/lib/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterContextProvider,
  RouterProvider,
} from "@tanstack/react-router";
import { within, userEvent, waitFor } from "storybook/test";
import { routeTree } from "@/routeTree.gen";
import { startScenario, type Scenario } from "./scenario";

export function page(path: string, scenario: Scenario = {}, children?: ReactNode) {
  const createRuntime = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const history = createMemoryHistory({ initialEntries: [path] });
    const router = createRouter({
      routeTree,
      history,
      context: { queryClient },
      defaultPendingMs: 0,
    });
    return { router, queryClient, history };
  };
  let runtime: ReturnType<typeof createRuntime>;
  return {
    beforeEach() {
      const restore = startScenario(scenario);
      runtime = createRuntime();
      return () => {
        runtime.queryClient.clear();
        runtime.history.destroy();
        restore();
      };
    },
    render: () => (
      <QueryClientProvider client={runtime.queryClient}>
        {children ? (
          <RouterContextProvider router={runtime.router}>
            <AuthProvider>
              <ChillApiProvider>{children}</ChillApiProvider>
            </AuthProvider>
          </RouterContextProvider>
        ) : (
          <RouterProvider router={runtime.router} />
        )}
      </QueryClientProvider>
    ),
  };
}

export function clickButtons(...names: (string | RegExp)[]) {
  return async () => {
    for (const name of names) {
      const button = await within(document.body).findByRole("button", { name });
      await waitFor(() => {
        if (button.matches(":disabled")) throw new Error(`Waiting for ${name}`);
      });
      await userEvent.click(button);
    }
  };
}
