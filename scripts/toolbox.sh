#!/usr/bin/env bash
# Private working files (agent config, design tooling, working notes, internal docs) live in a
# second, private Git repository, shelfsprite-toolbox, that shares this checkout's folder. The
# public repo's .gitignore leaves these paths out; the toolbox repo tracks only them. Its Git data
# sits in .toolbox.git/ at the top of this checkout, and `git tb ...` runs Git against it.
#
#   scripts/toolbox.sh init      First time, on the machine that has the files: commit what is on
#                                disk under the paths below into a new toolbox repo.
#   scripts/toolbox.sh clone URL Another machine: fetch the toolbox repo into this checkout.
#   scripts/toolbox.sh restore   Put back any toolbox file that is missing from disk (for example
#                                after pulling the commit that untracked them). Never overwrites.
#
# Day to day, after init or clone:
#   git tb status                 what changed in the toolbox files
#   git tb add -f <path>          start tracking a new file (-f because the public repo ignores it)
#   git tb commit -am "message"
#   git tb push
#
# Keep PATHS in step with the "Private working files" block in .gitignore.
set -euo pipefail

PATHS=(
  .claude
  .codex
  .design-sync
  .design-sync-build
  .impeccable
  skills-lock.json
  JOURNAL.md
  STATE.md
  todo.md
  docs/superpowers
  docs/design-review
  docs/design
  docs/backlog.md
  docs/benchmarks.md
  docs/repo-review-2026-09-01.md
  docs/2026-09-11-issue-85-price-tracking.md
  docs/2026-09-23-issue-draft-production-migrate-step.md
)

top="$(git rev-parse --show-toplevel)"
tbdir="$top/.toolbox.git"
tb() { git --git-dir="$tbdir" --work-tree="$top" "$@"; }

die() {
  echo "toolbox: $*" >&2
  exit 1
}

setup_local() {
  # Toolbox status lists only the files it tracks, not the whole public checkout.
  tb config status.showUntrackedFiles no
  # `git tb ...` from anywhere in this checkout.
  git -C "$top" config alias.tb \
    '!git --git-dir="$(git rev-parse --show-toplevel)/.toolbox.git" --work-tree="$(git rev-parse --show-toplevel)"'
  # Keep the public repo from listing .toolbox.git/ even before .gitignore mentions it.
  local exclude="$top/.git/info/exclude"
  mkdir -p "$(dirname "$exclude")"
  grep -qxF '/.toolbox.git/' "$exclude" 2>/dev/null || echo '/.toolbox.git/' >>"$exclude"
}

cmd_init() {
  [ -e "$tbdir" ] && die ".toolbox.git already exists; nothing to do."

  # The files to keep: whatever the public repo tracks under PATHS right now, plus files there
  # that are neither tracked nor ignored. Ignored build state (.design-sync/.cache,
  # .design-sync-build/ds.css, node_modules) stays out.
  local files=()
  while IFS= read -r -d '' f; do
    [ -e "$top/$f" ] && files+=("$f")
  done < <(
    {
      git -C "$top" ls-files -z -- "${PATHS[@]}"
      git -C "$top" ls-files -z --others --exclude-standard -- "${PATHS[@]}"
    } | sort -zu
  )
  [ "${#files[@]}" -gt 0 ] || die "no files found under the toolbox paths. Run this on main before pulling the commit that untracks them."

  git init --quiet --bare --initial-branch=main "$tbdir"
  setup_local
  tb add -f -- "${files[@]}"
  tb commit --quiet -m "Import private working files from the public shelfsprite repo"
  echo "toolbox: committed ${#files[@]} files to .toolbox.git"

  # Pulling the commit that untracks these paths would stop on any file edited locally. The
  # toolbox commit above holds those edits, so put the public copies back to their committed
  # state; `scripts/toolbox.sh restore` brings the toolbox versions back after the pull.
  local edited=()
  while IFS= read -r -d '' f; do edited+=("$f"); done < <(
    git -C "$top" diff --name-only -z HEAD -- "${PATHS[@]}"
  )
  if [ "${#edited[@]}" -gt 0 ]; then
    git -C "$top" checkout HEAD -- "${edited[@]}"
    echo "toolbox: ${#edited[@]} locally edited files are saved in the toolbox; run"
    echo "         'scripts/toolbox.sh restore' after pulling to get them back."
  fi

  cat <<'EOF'
toolbox: next, connect it to the private GitHub repo and push:
  git tb remote add origin git@github.com:ccmalcom/shelfsprite-toolbox.git
  git tb push -u origin main
EOF
}

cmd_clone() {
  local url="${1:-}"
  [ -n "$url" ] || die "usage: scripts/toolbox.sh clone <repo url>"
  [ -e "$tbdir" ] && die ".toolbox.git already exists; use 'git tb pull' instead."
  git clone --quiet --bare "$url" "$tbdir"
  tb config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
  # A remote with no default branch set leaves HEAD pointing nowhere; the toolbox uses main.
  tb rev-parse --verify --quiet HEAD >/dev/null || tb symbolic-ref HEAD refs/heads/main
  tb rev-parse --verify --quiet HEAD >/dev/null || die "the toolbox repo has no main branch."
  setup_local
  tb reset --quiet
  cmd_restore
}

cmd_restore() {
  [ -d "$tbdir" ] || die "no .toolbox.git here; run init or clone first."
  local missing=()
  while IFS= read -r -d '' f; do missing+=("$f"); done < <(tb ls-files -z --deleted)
  if [ "${#missing[@]}" -eq 0 ]; then
    echo "toolbox: every toolbox file is on disk."
    return
  fi
  tb checkout -- "${missing[@]}"
  echo "toolbox: restored ${#missing[@]} files."
}

case "${1:-}" in
  init) cmd_init ;;
  clone)
    shift
    cmd_clone "$@"
    ;;
  restore) cmd_restore ;;
  *) die "usage: scripts/toolbox.sh init | clone <repo url> | restore" ;;
esac
