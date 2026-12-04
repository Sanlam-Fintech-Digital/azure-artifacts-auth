#!/usr/bin/env bash
# Usage: mask-feed-details.sh <value>...
#
# Masks feed details in the rest of the job's log. GitHub masks a secret only where its exact
# text appears, but tools print parts of it: NuGet logs other URLs under the same organisation,
# and package ids in lower case. So each value is masked whole and in lower case, and so is each
# `<name>=` prefix, each host that is not a shared Azure DevOps host, and each URL path segment
# that is not a fixed part of an Azure Artifacts URL. A value may hold several lines. Parts shorter
# than three characters are left alone: masking them would hide most of the log and reveal little.
set -euo pipefail

mask() {
  local value="$1"
  if [ "${#value}" -ge 3 ]; then
    echo "::add-mask::$value"
    local lower="${value,,}"
    if [ "$lower" != "$value" ]; then
      echo "::add-mask::$lower"
    fi
  fi
}

mask_url() {
  local url="$1" rest host segment
  rest="${url#*://}"
  host="${rest%%/*}"
  case "${host,,}" in
    pkgs.dev.azure.com | dev.azure.com) ;;
    *.pkgs.visualstudio.com) mask "${host%%.*}" ;;
    *.visualstudio.com) mask "${host%%.*}" ;;
    *) mask "$host" ;;
  esac
  if [ "$rest" = "$host" ]; then
    return
  fi
  IFS='/' read -ra segments <<< "${rest#*/}"
  for segment in "${segments[@]}"; do
    case "$segment" in
      '' | _packaging | npm | registry | nuget | v2 | v3 | index.json) ;;
      *) mask "$segment" ;;
    esac
  done
}

for value in "$@"; do
  while IFS= read -r line; do
    line="${line//$'\r'/}"
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    if [ -z "$line" ]; then
      continue
    fi
    mask "$line"
    # URL schemes and hosts are case-insensitive, and the CLI prints them in lower case.
    if [[ "${line,,}" == *=https://* ]]; then
      mask "${line%%=*}"
      line="${line#*=}"
    fi
    if [[ "${line,,}" == https://* ]]; then
      mask_url "$line"
    fi
  done <<< "$value"
done
