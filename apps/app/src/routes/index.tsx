import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { AppLayout } from "../app/AppLayout";
import { ChapterStudyScreen } from "../features/books/ChapterStudyScreen";
import { LibraryScreen } from "../features/books/LibraryScreen";
import { QuotesScreen } from "../features/books/QuotesScreen";
import { ReaderScreen } from "../features/books/ReaderScreen";
import { RecallScreen } from "../features/books/RecallScreen";
import { BrainScreen } from "../features/brain/BrainScreen";
import { CheckScreen } from "../features/brain/check/CheckScreen";
import { ExerciseScreen } from "../features/brain/ExerciseScreen";
import { QuickScreen } from "../features/brain/quick/QuickScreen";
import { ReadingExerciseScreen } from "../features/brain/reading/ReadingExerciseScreen";
import { ReadingScreen } from "../features/brain/reading/ReadingScreen";
import { SessionScreen } from "../features/brain/SessionScreen";
import { CourseScreen } from "../features/courses/CourseScreen";
import { CoursesScreen } from "../features/courses/CoursesScreen";
import { LessonScreen } from "../features/courses/LessonScreen";
import { UiKitScreen } from "../features/dev/UiKitScreen";
import { HomeScreen } from "../features/home/HomeScreen";
import { LanguagesScreen } from "../features/languages/LanguagesScreen";
import { PlayerScreen } from "../features/player/PlayerScreen";
import { ProgressScreen } from "../features/progress/ProgressScreen";
import { ReviewScreen } from "../features/review/ReviewScreen";
import { NotFoundScreen } from "../features/sections/NotFoundScreen";
import { SettingsScreen } from "../features/settings/SettingsScreen";
import { SongAddScreen } from "../features/songs/SongAddScreen";
import { SongScreen } from "../features/songs/SongScreen";
import { WordsScreen } from "../features/words/WordsScreen";

// Маршрути тонкі: лише зв'язують URL з екранами фіч.
const rootRoute = createRootRoute({ component: AppLayout, notFoundComponent: NotFoundScreen });

/** Старі адреси (до ADR 0006): закладка чи відкрите вікно після оновлення не має впасти в 404. */
const moved = (path: string, to: string) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: () => {
      throw redirect({ to, replace: true });
    },
  });

const routeTree = rootRoute.addChildren([
  createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomeScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/library", component: LibraryScreen }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/library/quotes",
    component: () => <QuotesScreen />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/library/$bookId",
    // Розділ і блок — щоб відкрити саме цитату.
    validateSearch: (search: Record<string, unknown>): { s?: number; b?: number } => ({
      s: Number.isInteger(search.s) ? (search.s as number) : undefined,
      b: Number.isInteger(search.b) ? (search.b as number) : undefined,
    }),
    component: function ReaderRoute() {
      const { bookId } = useParams({ from: "/library/$bookId" });
      const { s, b } = useSearch({ from: "/library/$bookId" });
      return (
        <ReaderScreen
          key={`${bookId}:${s}:${b}`}
          bookId={bookId}
          at={s === undefined ? undefined : { section: s, block: b ?? 0 }}
        />
      );
    },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/library/$bookId/recall/$section",
    component: function RecallRoute() {
      const { bookId, section } = useParams({ from: "/library/$bookId/recall/$section" });
      return <RecallScreen bookId={bookId} section={Number(section)} />;
    },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/library/$bookId/study/$section",
    component: function StudyRoute() {
      const { bookId, section } = useParams({ from: "/library/$bookId/study/$section" });
      return <ChapterStudyScreen bookId={bookId} section={Number(section)} />;
    },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/library/$bookId/quotes",
    component: function BookQuotesRoute() {
      const { bookId } = useParams({ from: "/library/$bookId/quotes" });
      return <QuotesScreen bookId={bookId} />;
    },
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/courses", component: CoursesScreen }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/courses/$courseId",
    component: function CourseRoute() {
      const { courseId } = useParams({ from: "/courses/$courseId" });
      return <CourseScreen key={courseId} courseId={courseId} />;
    },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/courses/$courseId/$lessonId",
    component: function LessonRoute() {
      const { courseId, lessonId } = useParams({ from: "/courses/$courseId/$lessonId" });
      return (
        <LessonScreen key={`${courseId}/${lessonId}`} courseId={courseId} lessonId={lessonId} />
      );
    },
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/languages", component: LanguagesScreen }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/languages/watch",
    component: PlayerScreen,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/languages/words",
    component: WordsScreen,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/languages/song",
    component: SongAddScreen,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/languages/song/$songId",
    component: function SongRoute() {
      const { songId } = useParams({ from: "/languages/song/$songId" });
      return <SongScreen key={songId} songId={songId} />;
    },
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/review", component: ReviewScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/brain", component: BrainScreen }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/brain/session",
    component: SessionScreen,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/brain/reading",
    component: ReadingScreen,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/brain/reading/$mode",
    component: function ReadingModeRoute() {
      const { mode } = useParams({ from: "/brain/reading/$mode" });
      return <ReadingExerciseScreen key={mode} mode={mode} />;
    },
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/brain/check", component: CheckScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/brain/test", component: QuickScreen }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/brain/$exerciseId",
    component: function ExerciseRoute() {
      const { exerciseId } = useParams({ from: "/brain/$exerciseId" });
      return <ExerciseScreen key={exerciseId} exerciseId={exerciseId} />;
    },
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/progress", component: ProgressScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/dev/ui", component: UiKitScreen }),
  moved("/practice", "/"),
  moved("/training", "/brain"),
  moved("/training/$exerciseId", "/brain"),
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
