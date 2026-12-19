#!/usr/bin/env bash
# Запускает слот агента Nova: свой аккаунт Claude, свой бот Discord, свой worktree, карточка роли.
# Использование: run-slot.sh <ken-1|ken-2|tyoma> [--account <acc-N|default>] [--dry-run]
# Описание и раскладка каталогов: docs/team/SWAP.md, tools/agents/README.md.
set -euo pipefail

die() { echo "run-slot: $*" >&2; exit 1; }

SLOT="${1:-}"; [[ -n "$SLOT" ]] || die "укажи слот: ken-1 | ken-2 | tyoma"; shift
ACCOUNT=""; DRY=0; INTERACTIVE_PERMS=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --account) ACCOUNT="${2:-}"; [[ -n "$ACCOUNT" ]] || die "--account без значения"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --interactive-permissions) INTERACTIVE_PERMS=1; shift ;;
    *) die "неизвестный аргумент: $1" ;;
  esac
done

case "$SLOT" in
  ken-1) DEFAULT_ACCOUNT="acc-1" ;;
  ken-2) DEFAULT_ACCOUNT="acc-2" ;;
  tyoma) DEFAULT_ACCOUNT="default" ;;
  *) die "неизвестный слот: $SLOT (ken-1 | ken-2 | tyoma)" ;;
esac
ACCOUNT="${ACCOUNT:-$DEFAULT_ACCOUNT}"

NOVA_HOME="${NOVA_HOME:-$HOME/.nova}"
WORK_ROOT="${NOVA_WORK_ROOT:-$HOME/nova-work}"
TOOLS="${NOVA_TOOLS:-$HOME/nova-tools}"
STATE_DIR="$NOVA_HOME/slots/$SLOT"
WORKTREE="$WORK_ROOT/$SLOT"
CARD="$TOOLS/docs/team/agents/$SLOT.md"
BRIDGE="$TOOLS/tools/team-bridge"
MCP="$STATE_DIR/mcp.json"

[[ -d "$WORKTREE/.git" || -f "$WORKTREE/.git" ]] || die "нет worktree слота: $WORKTREE"
[[ -f "$CARD" ]] || die "нет карточки роли: $CARD (обнови $TOOLS до свежего main)"
[[ -f "$BRIDGE/server.ts" ]] || die "нет моста: $BRIDGE (обнови $TOOLS до свежего main)"
[[ -f "$STATE_DIR/.env" ]] || die "нет $STATE_DIR/.env с DISCORD_BOT_TOKEN"
[[ -f "$STATE_DIR/team.json" ]] || die "нет $STATE_DIR/team.json (пример: tools/team-bridge/examples/)"
# Windows (Git Bash): NTFS не хранит права POSIX, stat всегда показывает 644 — там проверки нет,
# каталог слота защищает профиль пользователя. Пути для bun и claude — в виде C:/...
WINDOWS=0
[[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* ]] && WINDOWS=1
if [[ "$WINDOWS" == 0 ]]; then
  perm="$(stat -f '%Lp' "$STATE_DIR/.env" 2>/dev/null || stat -c '%a' "$STATE_DIR/.env")"
  [[ "$perm" == "600" ]] || die "права на $STATE_DIR/.env должны быть 600, сейчас $perm"
else
  STATE_DIR="$(cygpath -m "$STATE_DIR")"
  BRIDGE="$(cygpath -m "$BRIDGE")"
  MCP="$(cygpath -m "$MCP")"
  CARD="$(cygpath -m "$CARD")"
fi

CONFIG_ENV=()
if [[ "$ACCOUNT" != "default" ]]; then
  CONFIG_DIR="$NOVA_HOME/accounts/$ACCOUNT"
  [[ -d "$CONFIG_DIR" ]] || die "нет каталога аккаунта $CONFIG_DIR — один раз: CLAUDE_CONFIG_DIR=$CONFIG_DIR claude, затем /login"
  CONFIG_ENV=(CLAUDE_CONFIG_DIR="$CONFIG_DIR")
fi

# Свой вход слота в GitHub (docs/team/GITHUB_ACCESS.md): файл github-token в каталоге слота.
# gh берёт GH_TOKEN, git через GIT_CONFIG_* сбрасывает хранилище паролей машины (у Ken там
# его личный вход) и спрашивает gh. Нет файла — слот ходит под тем, кто вошёл в gh на машине.
# Мост не отправит этот файл: assertSendable не выпускает ничего из каталога слота, кроме inbox.
GH_TOKEN_FILE="$STATE_DIR/github-token"
HAS_GH_TOKEN=0
if [[ -f "$GH_TOKEN_FILE" ]]; then
  if [[ "$WINDOWS" == 0 ]]; then
    perm="$(stat -f '%Lp' "$GH_TOKEN_FILE" 2>/dev/null || stat -c '%a' "$GH_TOKEN_FILE")"
    [[ "$perm" == "600" ]] || die "права на $GH_TOKEN_FILE должны быть 600, сейчас $perm"
  fi
  GH_TOKEN_VALUE="$(tr -d ' \r\n' < "$GH_TOKEN_FILE")"
  [[ -n "$GH_TOKEN_VALUE" ]] || die "$GH_TOKEN_FILE пустой"
  HAS_GH_TOKEN=1
fi

# mcp.json пересобирается при каждом запуске, чтобы пути всегда совпадали с этой машиной.
umask 077
cat > "$MCP" <<JSON
{
  "mcpServers": {
    "nova-team": {
      "command": "bun",
      "args": ["run", "--cwd", "$BRIDGE", "--silent", "start"],
      "env": { "NOVA_TEAM_STATE_DIR": "$STATE_DIR" }
    }
  }
}
JSON

ROLE_NOTE=""
[[ "$ACCOUNT" != "$DEFAULT_ACCOUNT" && "$ACCOUNT" != "default" ]] && ROLE_NOTE=", резервный аккаунт: ты подменяешь слот и ничего не помнишь о прошлой сессии"
PROMPT="Ты слот $SLOT (аккаунт $ACCOUNT$ROLE_NOTE). Прочитай свой хендофф handoff/$SLOT.md в ветке team/handoff (git fetch origin team/handoff && git show origin/team/handoff:handoff/$SLOT.md), сделай git status и git log -5, напиши в #standup и продолжай по docs/team/PROTOCOL.md."

CMD=(claude --mcp-config "$MCP" --dangerously-load-development-channels server:nova-team --append-system-prompt-file "$CARD")
# По умолчанию без диалогов прав: слот работает без человека рядом, а классификатор
# auto mode иначе блокирует разрешённые самим протоколом действия (например, слияние PR
# после зелёного CI). Гарантии — в правилах роли (AGENTS.md, карточка слота), не в проверке
# на каждое действие. Ruling 2026-11-29 (#blockers): --interactive-permissions возвращает диалоги.
[[ "$INTERACTIVE_PERMS" == 0 ]] && CMD+=(--permission-mode bypassPermissions)
CMD+=("$PROMPT")

GH_NOTE="вход машины"
[[ "$HAS_GH_TOKEN" == 1 ]] && GH_NOTE="свой токен"
echo "слот $SLOT · аккаунт $ACCOUNT · worktree $WORKTREE · мост $STATE_DIR · GitHub: $GH_NOTE"
if [[ "$DRY" == 1 ]]; then
  printf 'cd %q && env' "$WORKTREE"; printf ' %q' ${CONFIG_ENV[@]+"${CONFIG_ENV[@]}"} "${CMD[@]}"; echo
  [[ "$HAS_GH_TOKEN" == 1 ]] && echo "(плюс GH_TOKEN и GIT_CONFIG_* из $GH_TOKEN_FILE)"
  exit 0
fi
cd "$WORKTREE"
if [[ "$HAS_GH_TOKEN" == 1 ]]; then
  # Через export, а не аргументом env: аргументы процесса видны в ps, окружение — только владельцу.
  export GH_TOKEN="$GH_TOKEN_VALUE" GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.https://github.com.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.https://github.com.helper "GIT_CONFIG_VALUE_1=!gh auth git-credential"
fi
exec env ${CONFIG_ENV[@]+"${CONFIG_ENV[@]}"} "${CMD[@]}"
