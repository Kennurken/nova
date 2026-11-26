#!/usr/bin/env bash
# Публикует хендофф слота в ветку team/handoff (один файл на слот, без force push).
# Использование: handoff.sh <ken-1|ken-2|tyoma>
# Текст берётся из <worktree слота>/.handoff.md (файл в .gitignore), шаблон — docs/team/handoff/TEMPLATE.md.
set -euo pipefail

die() { echo "handoff: $*" >&2; exit 1; }

SLOT="${1:-}"
case "$SLOT" in ken-1|ken-2|tyoma) ;; *) die "укажи слот: ken-1 | ken-2 | tyoma" ;; esac

WORK_ROOT="${ZOFU_WORK_ROOT:-$HOME/zofu-work}"
WORKTREE="$WORK_ROOT/$SLOT"
SRC="${ZOFU_HANDOFF_SRC:-$WORKTREE/.handoff.md}"
HWT="${ZOFU_HANDOFF_WORKTREE:-$WORK_ROOT/handoff}"
BRANCH="team/handoff"

[[ -f "$SRC" ]] || die "нет $SRC — заполни по docs/team/handoff/TEMPLATE.md"

# Два слота на одной машине делят один worktree хендоффов: берём простую блокировку.
LOCK="$HWT.lock"
for _ in $(seq 1 30); do mkdir "$LOCK" 2>/dev/null && break; sleep 1; done
[[ -d "$LOCK" ]] || die "не дождался блокировки $LOCK"
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

if [[ ! -e "$HWT/.git" ]]; then
  git -C "$WORKTREE" fetch -q origin "$BRANCH" || die "ветки $BRANCH нет на origin — её создаёт Ken (tools/agents/README.md)"
  git -C "$WORKTREE" worktree add -q "$HWT" -B "$BRANCH" "origin/$BRANCH"
fi

cd "$HWT"
git pull -q --rebase origin "$BRANCH"
mkdir -p handoff
cp "$SRC" "handoff/$SLOT.md"
git add "handoff/$SLOT.md"
if git diff --cached --quiet; then echo "handoff: без изменений"; exit 0; fi

TASK="$(grep -m1 -E '^\| *Задача *\|' "handoff/$SLOT.md" | sed -E 's/^\| *Задача *\| *([^ |]+).*/\1/' || true)"
git commit -q -m "chore(handoff): $SLOT ${TASK:-update}"
for _ in 1 2 3; do
  if git push -q origin "HEAD:$BRANCH"; then echo "handoff: $SLOT опубликован ($(git rev-parse --short HEAD))"; exit 0; fi
  git pull -q --rebase origin "$BRANCH"
done
die "не удалось запушить $BRANCH после 3 попыток"
