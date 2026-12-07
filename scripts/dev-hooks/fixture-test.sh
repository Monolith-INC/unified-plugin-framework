#!/usr/bin/env bash
# Run UPF against the one existing target-project checkout, not the UPF source.
set -euo pipefail

die() { printf 'UPF fixture: %s\n' "$*" >&2; exit 1; }
git_at() { git -C "$fixture" "$@"; }
clean() {
  local changes
  changes=$(git_at status --porcelain --untracked-files=normal) || die 'Cannot read fixture status.'
  [[ -z $changes ]] || die 'Fixture has changes; preserve them before switching branches.'
}

fixture="${HOME:?HOME is required}/Projects/Fixtures/unified-plugin-framework-fixture-project"
[[ -d $fixture && ! -L $fixture ]] || die "Existing fixture directory required: $fixture"
root=$(git_at rev-parse --show-toplevel 2>/dev/null) || die 'Fixture must be its own Git checkout.'
[[ $root == "$(cd "$fixture" && pwd -P)" ]] || die 'Fixture must be the Git checkout root.'
[[ $(git_at rev-parse --absolute-git-dir) == "$root/.git" && -d $root/.git && ! -L $root/.git ]] ||
  die 'Use the primary fixture checkout, not a linked worktree.'
fixture=$root

action=${1:-}
[[ -n $action ]] || die 'Usage: fixture-test.sh start BRANCH | run -- COMMAND [ARG...] | finish'
shift
current=$(git_at symbolic-ref --quiet --short HEAD) || die 'Fixture is on a detached HEAD.'
develop=$(git_at rev-parse --verify 'refs/heads/develop^{commit}') || die 'Fixture has no local develop branch.'
pattern='^(feature|user-story|bugfix|hotfix|refactor|chore|task|spike)/[0-9]{4,}-[a-z0-9]+(-[a-z0-9]+)*$'

require_test_branch() {
  [[ $current =~ $pattern ]] || die 'Not on an issue-named fixture test branch.'
  local base
  base=$(git_at config --local --get "branch.$current.upfFixtureBase") ||
    die 'Branch was not registered by the fixture start command.'
  [[ $base =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || die 'Invalid recorded develop base.'
  git_at merge-base --is-ancestor "$base" "$current" ||
    die 'Branch no longer contains its recorded develop base.'
}

case "$action" in
  start)
    [[ $# == 1 && $1 =~ $pattern ]] || die 'Use a name like feature/0123-feature-description.'
    [[ $current == develop ]] || die 'Start from the fixture checkout on develop.'
    clean
    git_at switch --no-track -c "$1" "$develop"
    git_at config --local "branch.$1.upfFixtureBase" "$develop"
    ;;
  run)
    [[ $# -gt 1 && $1 == -- ]] || die 'Usage: fixture-test.sh run -- COMMAND [ARG...]'
    shift
    require_test_branch
    cd "$fixture"
    exec "$@"
    ;;
  finish)
    [[ $# == 0 ]] || die 'Usage: fixture-test.sh finish'
    require_test_branch
    clean
    git_at merge-base --is-ancestor "$current" refs/heads/develop ||
      die 'Test branch contains commits not on develop; preserve or review them before deletion.'
    git_at switch develop
    git_at branch --delete "$current"
    ;;
  *)
    die 'Usage: fixture-test.sh start BRANCH | run -- COMMAND [ARG...] | finish'
    ;;
esac
