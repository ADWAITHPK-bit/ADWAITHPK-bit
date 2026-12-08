#!/usr/bin/env bash
set -euo pipefail

branch=$GITHUB_REF_NAME
render_commit=$(git rev-parse HEAD)
cp assets/avatar.gif .render/published-avatar.gif
cp assets/avatar.sha256 .render/published-avatar.sha256
git restore --worktree -- assets/avatar.gif assets/avatar.sha256
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

for attempt in 1 2 3; do
  git fetch origin "$branch"
  if ! git diff --quiet "$render_commit" FETCH_HEAD -- scripts paintflow render.html .github/workflows/avatar.yml; then
    echo "A newer renderer is on the branch. Its workflow will publish the next image."
    exit 0
  fi
  git switch --detach FETCH_HEAD
  cp .render/published-avatar.gif assets/avatar.gif
  cp .render/published-avatar.sha256 assets/avatar.sha256

  python3 - <<'PY'
from hashlib import sha256
from pathlib import Path
import re

readme = Path("README.md")
if readme.exists():
    version = sha256(Path("assets/avatar.gif").read_bytes()).hexdigest()[:16]
    original = readme.read_text(encoding="utf-8")
    updated = re.sub(r"(\./assets/avatar\.gif)(?:\?v=[0-9a-f]+)?(?=[\")])",
                     lambda match: match[1] + "?v=" + version, original)
    if original != updated:
        readme.write_text(updated, encoding="utf-8")
PY

  git add assets/avatar.gif assets/avatar.sha256
  if [ -f README.md ]; then git add README.md; fi
  if git diff --cached --quiet; then exit 0; fi
  git commit -m 'Refresh animated profile photo'
  if git push origin "HEAD:refs/heads/$branch"; then exit 0; fi
done

echo "Unable to publish the avatar after three Git pushes." >&2
exit 1
