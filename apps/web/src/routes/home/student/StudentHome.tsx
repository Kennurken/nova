import { HomeGrid } from "../HomeBlock";
import { GradesBlock } from "./GradesBlock";
import { NextLessonBlock } from "./NextLessonBlock";
import { TermBlock } from "./TermBlock";
import { TodayBlock } from "./TodayBlock";

/**
 * Student home: what is next and where it is (hero with the route), how the term is going,
 * the latest grades and today's timetable. Each block loads and fails on its own.
 */
export default function StudentHome() {
  return (
    <HomeGrid>
      <NextLessonBlock index={0} className="lg:col-span-8" />
      <TermBlock index={1} className="lg:col-span-4" />
      <GradesBlock index={2} className="lg:col-span-7" />
      <TodayBlock index={3} className="lg:col-span-5" />
    </HomeGrid>
  );
}
