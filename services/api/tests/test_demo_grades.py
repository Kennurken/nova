"""The rules of the demo grades (`app/demo/grades.py`): pure, no database."""

from datetime import date

from app.demo import data
from app.demo import grades as g
from app.structure.weeks import education_week

STARTS = date.fromisoformat(data.TERM["starts_on"])
ENDS = date.fromisoformat(data.TERM["ends_on"])


def test_points_are_stable_and_in_range() -> None:
    logins = [login for login, _, _ in data.students()]
    for login in logins:
        assert 35 <= g.level(login) <= 44 or 50 <= g.level(login) <= 95
        first = g.points(login, "ALG", "practice", date(2026, 10, 6))
        assert first == g.points(login, "ALG", "practice", date(2026, 10, 6))
        assert 0 <= first <= 100
        assert abs(first - g.level(login)) <= 15
    # A few students fall behind, so the rating has someone to mark in most groups.
    assert 10 <= sum(g.level(login) < 50 for login in logins) <= 20
    # Students differ: the class is not one flat level.
    assert len({g.level(login) for login in logins}) > 20


def test_about_three_in_four_are_graded() -> None:
    graded = sum(
        g.graded_in_class(login, "DB", "lab", date(2026, 9, 1 + day))
        for login, _, _ in data.students()
        for day in range(20)
    )
    assert 0.70 < graded / (200 * 20) < 0.80


def test_lectures_get_no_class_grades() -> None:
    lecture = g.LessonDays(weekday=2, week_parity="all", lesson_type="lecture")
    assert list(g.class_days(lecture, STARTS, ENDS, g.GRADES_UNTIL)) == []


def test_class_days_follow_the_weekday_parity_and_the_cut_off() -> None:
    lab = g.LessonDays(weekday=3, week_parity="odd", lesson_type="lab")
    days = list(g.class_days(lab, STARTS, ENDS, g.GRADES_UNTIL))
    assert days
    for day in days:
        assert day.isoweekday() == 3
        week = education_week(STARTS, ENDS, day)
        assert week is not None
        assert week.parity == "odd"
        assert STARTS <= day <= g.GRADES_UNTIL
    # The term starts on a Tuesday: the Monday practice of week 1 was never held.
    monday = g.LessonDays(weekday=1, week_parity="all", lesson_type="practice")
    assert min(g.class_days(monday, STARTS, ENDS, g.GRADES_UNTIL)) == date(2026, 9, 7)
    # An earlier `until` gives a prefix of the same days.
    early = list(g.class_days(lab, STARTS, ENDS, date(2026, 10, 1)))
    assert early == [d for d in days if d <= date(2026, 10, 1)]


def test_first_midterm_after_its_week() -> None:
    assert not g.midterm1_due(STARTS, date(2026, 10, 24))  # Saturday of week 8
    assert g.midterm1_due(STARTS, date(2026, 10, 25))  # its Sunday
    assert g.midterm1_due(STARTS, g.GRADES_UNTIL)


def test_the_hash_is_the_one_the_web_demo_uses() -> None:
    """Same values as `apps/web/src/demo/gradeRules.test.ts`: change both or neither."""
    assert g._number("a") == 444641715
    assert g._number("st.se241.01", "ALG", "practice", date(2026, 10, 6)) == 1591177230
    assert g.level("st.se241.01") == 56
    assert g.level("st.se241.15") == 37
    assert g.points("st.se241.01", "ALG", "practice", date(2026, 10, 6)) == 47


def test_milestones_come_due_in_order() -> None:
    assert g.milestones_due(STARTS, ENDS, date(2026, 10, 24)) == []
    assert g.milestones_due(STARTS, ENDS, date(2026, 10, 25)) == ["midterm1"]
    assert g.milestones_due(STARTS, ENDS, date(2026, 12, 13)) == ["midterm1", "midterm2"]
    assert g.milestones_due(STARTS, ENDS, ENDS) == ["midterm1", "midterm2", "exam"]
    assert g.milestone_day(STARTS, ENDS, "midterm2") == date(2026, 12, 13)
    assert g.milestone_day(STARTS, ENDS, "exam") == ENDS
