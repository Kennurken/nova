import { HomeGrid } from "../HomeBlock";
import { GradesBlock } from "./GradesBlock";
import { NextLessonBlock } from "./NextLessonBlock";
import { StudyBlock } from "./StudyBlock";
import { TermBlock } from "./TermBlock";
import { TodayBlock } from "./TodayBlock";

/**
 * Student home: where the student studies, what is next and where it is (hero with the route), how the term is going,
 * the latest grades and today's timetable. Each block loads and fails on its own.
 */
export default function StudentHome() {
  return (
    <HomeGrid>
      <StudyBlock index={0} className="lg:col-span-12" />
      <NextLessonBlock index={1} className="lg:col-span-8" />
      <TermBlock index={2} className="lg:col-span-4" />
      <GradesBlock index={3} className="lg:col-span-7" />
      <TodayBlock index={4} className="lg:col-span-5" />
    </HomeGrid>
  );
}
