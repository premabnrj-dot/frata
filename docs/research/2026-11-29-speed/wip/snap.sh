#!/bin/bash
# Snapshot every lane worktree (commits + uncommitted + untracked) as a patch against the lane base, into the repo.
set -e
cd /home/user/frata
OUT=docs/research/2026-11-29-speed/wip; mkdir -p $OUT
S=/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad
for pair in C:a1264c0066eda6a92 D:a330457f5cc0dc4ca A:a3e296b41880cf946 B:aefbbd2d277ff9158; do
  lane=${pair%%:*}; id=${pair#*:}; wt=.claude/worktrees/agent-$id
  [ -d "$wt" ] || continue
  tmp=$(mktemp)
  ( cd $wt && cp .git/index $tmp 2>/dev/null || cp "$(git rev-parse --git-dir)/index" $tmp; GIT_INDEX_FILE=$tmp git add -A >/dev/null 2>&1; GIT_INDEX_FILE=$tmp git diff --cached --binary 7503be6 ) > $OUT/lane-$lane.patch
  ( cd $wt && git log --oneline 7503be6..HEAD ) > $OUT/lane-$lane.commits.txt
  rm -f $tmp
  for f in $S/lane-$lane.md $S/lane-$(echo $lane | tr A-Z a-z).md; do [ -f $f ] && cp $f $OUT/lane-$lane.status.md; done; true
  echo "$lane $(wc -l < $OUT/lane-$lane.patch) patch lines, $(wc -l < $OUT/lane-$lane.commits.txt) commits"
done
mkdir -p $OUT/lab && cp $S/lab/*.mjs $S/lab/*.json $OUT/lab/ 2>/dev/null || true
cp $S/lane-rules.md $OUT/lane-rules.md
