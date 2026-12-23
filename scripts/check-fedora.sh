#!/bin/sh
# Run inside a clean Fedora container, from the project folder (CI does this; see .github/workflows/ci.yml):
#   docker run --rm --privileged --device /dev/fuse -v "$PWD:/work" -w /work fedora:latest sh scripts/check-fedora.sh
# It proves two things: the .rpm installs with dnf alone and the installed app passes its self-test, and the AppImage
# starts the ordinary way (mounted, not unpacked) on a system without libfuse2.
set -eu

rpm_file=$(ls release/RTStoryTracker-*-linux-x86_64.rpm | sort -V | tail -1)
image=$(ls release/RTStoryTracker-*-linux-x86_64.AppImage | sort -V | tail -1)
reports=self-test-reports
mkdir -p "$reports"

passed() {
  test -f "$1" || { echo "$2: no report"; exit 1; }
  grep -q '"ok": *true' "$1" || { echo "$2 failed:"; cat "$1"; exit 1; }
  echo "$2: passed"
}

# The package first, on the untouched system, so that nothing the test itself needs can hide a missing dependency.
dnf install -y -q "./$rpm_file"
app=$(rpm -ql rt-story-tracker | grep -E '^/opt/.+/rt-story-tracker$')
missing=$(ldd "$app" | grep 'not found' || true)
if [ -n "$missing" ]; then
  echo "The .rpm installed, but these libraries are still missing:"
  echo "$missing"
  exit 1
fi

# The test's own screen. fuse3 (fusermount3) is on Fedora Workstation as it comes, but not in the bare container.
dnf install -y -q xorg-x11-server-Xvfb xorg-x11-xauth fuse3
xvfb-run -a "$app" --no-sandbox "--self-test=$PWD/$reports/fedora-rpm.json" || true
passed "$reports/fedora-rpm.json" "Fedora .rpm"

if rpm -q fuse-libs >/dev/null 2>&1; then
  echo "libfuse2 (fuse-libs) is installed here, so the AppImage run would prove nothing."
  exit 1
fi
chmod +x "$image"
xvfb-run -a "./$image" --no-sandbox "--self-test=$PWD/$reports/fedora-appimage.json" || true
passed "$reports/fedora-appimage.json" "Fedora AppImage"

dnf remove -y -q rt-story-tracker
grep -m1 PRETTY_NAME /etc/os-release
