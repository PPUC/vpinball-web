#!/bin/bash
#
# Moves the pins in pins.env.
#
#   tools/bump-pins.sh                         vpinball master and ppuc main, now
#   tools/bump-pins.sh <vpinball sha> <ppuc sha>   these (the canary's notice
#                                              gives the pair it built)
#
# Then build (tools/build.sh), try a table, and commit pins.env.

set -euo pipefail

cd "$(dirname "$0")/.."
source ./pins.env

NEW_VPINBALL_SHA="${1:-$(git ls-remote "https://github.com/${VPINBALL_REPO}.git" refs/heads/master | cut -f1)}"
NEW_PPUC_SHA="${2:-$(git ls-remote "https://github.com/${PPUC_REPO}.git" refs/heads/main | cut -f1)}"

for sha in "${NEW_VPINBALL_SHA}" "${NEW_PPUC_SHA}"; do
   if ! [[ "${sha}" =~ ^[0-9a-f]{40}$ ]]; then
      echo "Not a full commit SHA: ${sha}" >&2
      exit 1
   fi
done

perl -i -pe"s/^VPINBALL_SHA=.*/VPINBALL_SHA=${NEW_VPINBALL_SHA}/; s/^PPUC_SHA=.*/PPUC_SHA=${NEW_PPUC_SHA}/" pins.env

echo "vpinball ${VPINBALL_SHA} -> ${NEW_VPINBALL_SHA}"
echo "ppuc     ${PPUC_SHA} -> ${NEW_PPUC_SHA}"
