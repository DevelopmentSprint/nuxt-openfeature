#!/usr/bin/env bash
# Scan for committed secrets with a pinned, checksum-verified Gitleaks binary.
#
#   bash scripts/secrets-scan.sh staged    # staged changes (pre-commit)
#   bash scripts/secrets-scan.sh history   # full git history (pre-push)
#
# The binary is downloaded once per version into the user cache and verified
# against the SHA-256 sums published with the Gitleaks release. Keep VERSION in
# step with the scanner pinned in .github/workflows/npm-publish.yml.
set -euo pipefail

VERSION="8.30.1"
mode="${1:-staged}"

case "$(uname -s)_$(uname -m)" in
  Darwin_arm64) asset="darwin_arm64"; sum="b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5" ;;
  Darwin_x86_64) asset="darwin_x64"; sum="dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709" ;;
  Linux_aarch64 | Linux_arm64) asset="linux_arm64"; sum="e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080" ;;
  Linux_x86_64) asset="linux_x64"; sum="551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb" ;;
  *)
    echo "secrets-scan: no pinned Gitleaks build for $(uname -s) $(uname -m)" >&2
    exit 1
    ;;
esac

cache_dir="${XDG_CACHE_HOME:-$HOME/.cache}/nuxt-openfeature/gitleaks/${VERSION}"
bin="${cache_dir}/gitleaks"

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

if [ ! -x "$bin" ]; then
  mkdir -p "$cache_dir"
  archive="$(mktemp "${cache_dir}/download.XXXXXX")"
  trap 'rm -f "$archive"' EXIT
  url="https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/gitleaks_${VERSION}_${asset}.tar.gz"
  echo "secrets-scan: downloading Gitleaks ${VERSION} (${asset})" >&2
  curl --fail --silent --show-error --location --output "$archive" "$url"
  actual="$(sha256 "$archive")"
  if [ "$actual" != "$sum" ]; then
    echo "secrets-scan: checksum mismatch for ${url}" >&2
    echo "  expected ${sum}" >&2
    echo "  actual   ${actual}" >&2
    exit 1
  fi
  tar -xzf "$archive" -C "$cache_dir" gitleaks
  chmod +x "$bin"
fi

case "$mode" in
  staged) exec "$bin" git --staged --redact --no-banner ;;
  history) exec "$bin" git --redact --no-banner ;;
  *)
    echo "secrets-scan: unknown mode '${mode}' (expected staged or history)" >&2
    exit 2
    ;;
esac
