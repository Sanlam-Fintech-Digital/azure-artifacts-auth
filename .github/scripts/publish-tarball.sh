#!/usr/bin/env bash
# Publish one npm tarball to one registry. When that version is already there, only move the
# dist-tag to it, so a re-run after a partial failure converges.
#
# Usage: publish-tarball.sh <tarball> <registry> <dist-tag>
#
# NPM_CONFIG_USERCONFIG must already point at an npm config that holds the registry's credential.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: publish-tarball.sh <tarball> <registry> <dist-tag>" >&2
  exit 2
fi
if [ -z "${NPM_CONFIG_USERCONFIG:-}" ]; then
  echo "publish-tarball.sh: set NPM_CONFIG_USERCONFIG to the npm config that holds the credential." >&2
  exit 2
fi

# Absolute, because the npm commands run from a temporary directory.
tarball="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
registry="$2"
dist_tag="$3"
# npm only finds the credential for a registry URL that ends in a slash.
case "$registry" in
  */) ;;
  *) registry="$registry/" ;;
esac

manifest="$(tar -xzOf "$tarball" package/package.json)"
name="$(node -p 'JSON.parse(process.argv[1]).name' "$manifest")"
version="$(node -p 'JSON.parse(process.argv[1]).version' "$manifest")"
case "$name" in
  @*/*) scope="${name%%/*}" ;;
  *)
    echo "publish-tarball.sh: $name is not a scoped package name." >&2
    exit 1
    ;;
esac

# An empty directory, so no project .npmrc can change the registry or the credential.
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
cd "$workdir"

registry_flags=(--registry "$registry" "--$scope:registry=$registry")

if published="$(npm view "$name@$version" version "${registry_flags[@]}" 2>/dev/null)" \
  && [ "$published" = "$version" ]; then
  echo "$name@$version is already on $registry. Pointing $dist_tag at it."
  npm dist-tag add "$name@$version" "$dist_tag" "${registry_flags[@]}"
else
  echo "Publishing $name@$version to $registry with dist-tag $dist_tag."
  npm publish "$tarball" --tag "$dist_tag" "${registry_flags[@]}"
fi
