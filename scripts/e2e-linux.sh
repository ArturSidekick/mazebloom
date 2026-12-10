#!/usr/bin/env bash
# Runs the browser suite on Linux by CI's recipe, from a clean copy of this checkout, so that a layout
# that only breaks under Linux fonts (wider than a Mac's SF) shows up before a push.
#
#   scripts/e2e-linux.sh                       the whole suite
#   scripts/e2e-linux.sh e2e/hud.spec.ts -g crowded --project=mobile     any Playwright arguments
#
# Needs only Docker. The image is node:22 (Debian) with Playwright's Chromium and its system packages,
# installed by `playwright install --with-deps` as in .github/workflows/ci.yml. It is CI's recipe, not
# CI's machine: the runner is Ubuntu on amd64, and this is Debian on whatever the host is. Here the HUD
# is drawn in DejaVu Sans, and a tray that wraps under it gives the number CI reported; that the runner
# has the very same font is likely, not shown. (The official Playwright image draws sans-serif in yet
# another font and does not show the failure at all.) The image is built once per Playwright version
# and kept as mazebloom-e2e-linux:<version>. The checkout is mounted read-only and copied inside the
# container; the only thing written back is Playwright's output, to test-results/ (git-ignored). The
# container is removed on exit, also after Ctrl-C.
#
# E2E_LINUX_WORKERS (default 2, what CI's 4-CPU runner gets) sets Playwright's workers, and
# E2E_LINUX_OUT (default test-results/ here) where Playwright's output goes. Like Playwright, the run
# empties that folder first, so it must be empty, missing, or hold an earlier run's output.
#
# Exit status: Playwright's own; 2 when the output folder is refused; 70 when the copy of the checkout
# into the container failed (nothing was tested).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
workers="${E2E_LINUX_WORKERS:-2}"
out="${E2E_LINUX_OUT:-$root/test-results}"

# the Playwright version the lockfile pins, read inside a container so the host needs no Node
version="$(docker run --rm -v "$root/package-lock.json:/lock.json:ro" node:22 \
  node -p "require('/lock.json').packages['node_modules/@playwright/test'].version")"
image="mazebloom-e2e-linux:$version"

if ! docker image inspect "$image" >/dev/null 2>&1; then
  echo "Building $image (once per Playwright version)..."
  docker build --rm -t "$image" - <<EOF
FROM node:22
RUN npx -y playwright@$version install --with-deps chromium && rm -rf /var/lib/apt/lists/* /root/.npm
EOF
fi

# The output folder is emptied: refuse one that holds anything but an earlier Playwright run, so that a
# mistyped E2E_LINUX_OUT cannot cost somebody's files.
if [ -e "$out" ] && [ ! -d "$out" ]; then
  echo "e2e-linux: $out is not a folder" >&2
  exit 2
fi
if [ -d "$out" ] && [ -n "$(ls -A "$out")" ] && [ ! -f "$out/.last-run.json" ]; then
  echo "e2e-linux: $out is not empty and holds no earlier Playwright run (.last-run.json):" >&2
  echo "           refusing to empty it. Name an empty or a new folder in E2E_LINUX_OUT." >&2
  exit 2
fi
mkdir -p "$out"
name="mazebloom-e2e-linux-$$"
# Bash runs a trap only once its foreground child is done, so the container runs in the background and
# the script waits for it: an interrupt then removes the container at once.
remove() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap remove EXIT
trap 'remove; exit 130' INT
trap 'remove; exit 143' TERM

# CI=1: the production build with the review pages, one retry, no .only (playwright.config.ts)
docker run --rm --init --name "$name" --ipc=host \
  -v "$root:/src:ro" \
  -v "$out:/out" \
  -e CI=1 -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  "$image" bash -c '
    set -uo pipefail
    mkdir /work
    # The mount is live. tar exits 1 when a file changed while it was read, which still copies it, but
    # also when it could not read a file at all, which does not. Its messages tell the two apart: only
    # the first is let through. A broken copy stops here, not later in npm or in a test for no reason
    # anyone could read.
    tar -C /src --exclude=./node_modules --exclude=./dist --exclude=./.git --exclude=./.work \
      --exclude=./test-results -cf - . 2>/tmp/tar.err | tar -C /work -xf -
    copied=("${PIPESTATUS[@]}")
    missed="$(grep -v "file changed as we read it\$" /tmp/tar.err || true)"
    if [ "${copied[0]}" -gt 1 ] || [ "${copied[1]}" -ne 0 ] || [ -n "$missed" ]; then
      [ -z "$missed" ] || echo "$missed" >&2
      echo "e2e-linux: copying the checkout failed (tar ${copied[0]}, untar ${copied[1]})." >&2
      echo "           Nothing was tested. If a file was being written just then, run again." >&2
      exit 70
    fi
    cd /work
    npm ci --no-audit --no-fund --loglevel=error || exit 1
    npx playwright test --workers='"$workers"' "$@"
    status=$?
    find /out -mindepth 1 -delete
    if [ -d test-results ]; then cp -R test-results/. /out/; fi
    chown -R "$HOST_UID:$HOST_GID" /out
    exit $status
  ' e2e-linux "$@" &
status=0
wait $! || status=$?
exit $status
