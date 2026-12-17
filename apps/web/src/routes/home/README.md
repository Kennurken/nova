# Role home (FE4)

`Home.tsx` renders `HomeHero` (greeting, date, term, university) and then one role page, lazy-loaded:
student and group leader use `student/StudentHome`, teacher `teacher/TeacherHome`, curator
`curator/CuratorHome`, dean office, rectorate, university and platform admin `admin/AdminHome`.
Each role page is a default export and edits only its own folder and its own i18n file.

## Strings

`packages/i18n/locales/{kk,ru,en}/home-<role>.json`, one top-level key (`homeCurator`, `homeTeacher`,
`homeStudent`, `homeAdmin`). Use `t("homeCurator.title")`. All three languages at once, no em dash.
Shared strings (greeting, block loading and error) are in `common.json`, section `home`.

## Page layout

```tsx
<HomeGrid>
  <HomeBlock index={0} title={...} state={load.state} onRetry={load.retry} className="lg:col-span-7" ...>
  <HomeBlock index={1} ... className="lg:col-span-5" />
</HomeGrid>
```

`HomeGrid`: 1 column below `lg` (1024 px), 12 columns from `lg`. Place blocks with `lg:col-span-N`.

## HomeBlock props

`index` (cascade position, capped at 5), `title` (the block's `h2`), `action?`, `tone?`
(`plain` | `tile` | `hero`), `state` (`loading` | `ready` | `empty` | `error`), `skeleton?`,
`empty?: { title, text?, action? }`, `onRetry?`, `interactive?` (lift 2 px and glow on hover, only when
the whole block is a target), `className?`, `children` (the `ready` content). The block owns the states,
`aria-busy`, the retry button and the entrance.

- `tone="tile"`: faint gradient and a 3 px accent bar, for a key number.
- `tone="hero"`: the big gradient, text is `text-on-grad` / `text-on-grad-sub`. Use for one block per page
  (the "next lesson"). Put nothing else on it that is not `text-on-grad*`.
- Data (tables, grade cells, lists of records) stays on `plain`.

## Data

```ts
const { state, data, retry } = useHomeLoad((api) => api.structure.listLessons({ ... }), [dep]);
const { iso, nowMinutes } = useToday(); // browser-local date and minutes, as schedule and map see it
```

`api` is `{ auth, structure, grades, students, ratings }`. `state` goes straight into `HomeBlock`; pass `"empty"`
yourself when `ready` data is an empty list. One hook per block: blocks load in parallel and fail alone.

## Motion

- `useHomeEntrance()`: true only for the first home render after a sign-in. Otherwise (and under reduced
  motion) it is false and everything is final at once. `HomeBlock` and `CountUp` already read it.
- `<CountUp value={n} format?={(n) => string} />`: counts 0 to `n` over `dur-count` (900 ms) on entrance,
  tabular figures, screen readers read the final number only.
- Do not add other autoplay motion. Allowed: hover (`shadow-glow`, 2 px lift), press scale 0.97, one-off
  motion on an action. Animate only transform, opacity, colour, background-position, stroke-dashoffset.

## Tokens (packages/ui-tokens)

Classes: `bg-grad-hero`, `bg-grad-tile`, `bg-grad-accent`, `text-on-grad`, `text-on-grad-sub`,
`shadow-glow`, `animate-grad-drift`, `duration-count`, breakpoint `lg:`. CSS variables: `--grad-hero`,
`--grad-tile`, `--grad-accent`, `--on-grad`, `--on-grad-sub`, `--glow-signal`, `--nova-dur-count`.
Gradients are for big moments only; text on them must use `text-on-grad` / `text-on-grad-sub`.
