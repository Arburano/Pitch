import { LayoutProvider } from "@study/ui";
import { RouterProvider } from "@tanstack/react-router";
import { router } from "../routes";
import { I18nProvider } from "../shared/i18n";

export function App() {
  return (
    <LayoutProvider>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </LayoutProvider>
  );
}
