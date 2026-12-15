import { createContext, useContext } from "react";

/** Шторка проєкту: новий (з необов'язковою назвою) або редагування (одразу на видаленні). */
export type ProjectSheetState =
  | { mode: "new"; name?: string }
  | { mode: "edit"; id: string; remove?: boolean };

export interface ProjectActions {
  create(name?: string): void;
  edit(id: string, opts?: { remove?: boolean }): void;
}

export const ProjectActionsContext = createContext<ProjectActions>({
  create: () => {},
  edit: () => {},
});
export const useProjectActions = () => useContext(ProjectActionsContext);
