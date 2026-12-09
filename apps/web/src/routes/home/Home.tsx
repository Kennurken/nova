import { lazy, Suspense, type ComponentType } from "react";
import type { Role } from "@nova/types";
import { withReload } from "../../lib/chunkReload";
import { useAuth } from "../../lib/useAuth";
import { HomeEntranceContext, useHomeEntranceOwner } from "./entrance";
import { HomeHero } from "./HomeHero";
import { HomeSkeleton } from "./HomeSkeleton";

// One chunk per role: a student never downloads the admin page.
const StudentHome = lazy(withReload(() => import("./student/StudentHome")));
const TeacherHome = lazy(withReload(() => import("./teacher/TeacherHome")));
const CuratorHome = lazy(withReload(() => import("./curator/CuratorHome")));
const AdminHome = lazy(withReload(() => import("./admin/AdminHome")));

const pageByRole: Record<Role, ComponentType> = {
  student: StudentHome,
  group_leader: StudentHome,
  teacher: TeacherHome,
  curator: CuratorHome,
  dean_office: AdminHome,
  rectorate: AdminHome,
  university_admin: AdminHome,
  // Not a university role: it has no groups or grades to show, only the system overview.
  platform_admin: AdminHome,
};

/**
 * The cabinet's home: the greeting hero, then the page of the signed-in role.
 * The entrance (play once per sign-in) is decided here and shared with every block below.
 */
export function Home() {
  const { me } = useAuth();
  const entrance = useHomeEntranceOwner();
  if (!me) return null;
  const Page = pageByRole[me.role];
  return (
    <HomeEntranceContext value={entrance}>
      <HomeHero me={me} />
      <Suspense fallback={<HomeSkeleton />}>
        <Page />
      </Suspense>
    </HomeEntranceContext>
  );
}
