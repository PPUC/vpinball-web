#!/bin/bash
#
# Builds Visual Pinball X's web version with PPUC's plugin linked in.
#
#   tools/build.sh fetch   vpinball and ppuc with git, at the revisions of
#                          pins.env, into work/ (or VPINBALL_DIR, PPUC_DIR)
#   tools/build.sh build   VPX's web build with PPUC, through ppuc's
#                          platforms/wasm/wasm64/build-vpinball.sh
#   tools/build.sh stage   the web folder into site/, as a web server serves it
#   tools/build.sh         all three
#
# VPX's web build loads no plugins at run time, so PPUC has to be linked into
# it. ppuc does that: build-vpinball.sh builds the plugin with Emscripten,
# copies VPX's sources from VPINBALL_SOURCE_DIR and configures VPX with ppuc's
# vpinball-ppuc.cmake, which fills VPX's VPX_EXTRA_STATIC_PLUGINS. VPX's web dependencies are
# built by VPX's own platforms/wasm-wasm64/external.sh, into
# <ppuc>/external/wasm-wasm64/vpinball/external.
#
# Needs Emscripten at the version VPX's CI uses (tools/build.sh emscripten
# prints it): source emsdk_env.sh first.
#
# PINS_VPINBALL_SHA / PINS_PPUC_SHA override the pins (the canary run builds
# vpinball master and ppuc main with them); PINS_VPINBALL_REPO /
# PINS_PPUC_REPO take another repository, also a local path.

set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd -P)"

source ./pins.env
VPINBALL_SHA="${PINS_VPINBALL_SHA:-${VPINBALL_SHA}}"
PPUC_SHA="${PINS_PPUC_SHA:-${PPUC_SHA}}"
# A local repository instead of GitHub's, to try a commit not yet pushed.
VPINBALL_REPO="${PINS_VPINBALL_REPO:-${VPINBALL_REPO}}"
PPUC_REPO="${PINS_PPUC_REPO:-${PPUC_REPO}}"

WORK="${WORK_DIR:-${ROOT}/work}"
VPINBALL_DIR="${VPINBALL_DIR:-${WORK}/vpinball}"
PPUC_DIR="${PPUC_DIR:-${WORK}/ppuc}"
SITE="${SITE_DIR:-${ROOT}/site}"
VPX_BUILD="${PPUC_DIR}/external/wasm-wasm64/vpinball/build/wasm-wasm64"

# A git checkout of $1 at $2 in $3. --filter=blob:none fetches the history
# without old file contents: VPX's version counts its commits.
#   $4 "history" for the history, else one commit
checkout() {
   local repo="$1" sha="$2" dir="$3" depth=() url
   [ "${4:-}" = "history" ] || depth=(--depth 1)
   case "${repo}" in
      /*|*:*) url="${repo}" ;;
      *) url="https://github.com/${repo}.git" ;;
   esac
   if [ ! -d "${dir}/.git" ]; then
      mkdir -p "${dir}"
      git -C "${dir}" init -q
      git -C "${dir}" remote add origin "${url}"
   fi
   git -C "${dir}" remote set-url origin "${url}"
   # The version stamps of an earlier build.
   git -C "${dir}" checkout -q -- . 2>/dev/null || true
   if [ "$(git -C "${dir}" rev-parse -q --verify HEAD 2>/dev/null || true)" != "${sha}" ]; then
      echo "Fetching ${repo} ${sha}"
      git -C "${dir}" fetch -q ${depth[@]+"${depth[@]}"} --filter=blob:none origin "${sha}"
      git -C "${dir}" checkout -q --detach "${sha}"
   fi
   echo "${repo} $(git -C "${dir}" rev-parse HEAD)"
}

# The Emscripten of VPX's own web build (its CI installs it with emsdk), else
# ppuc's EMSCRIPTEN_VERSION, which follows it.
emscripten_version() {
   local version
   version="$(sed -n 's/.*emsdk install \([0-9][0-9.]*\).*/\1/p' "${VPINBALL_DIR}/.github/workflows/vpinball.yml" 2>/dev/null | head -1)"
   if [ -z "${version}" ]; then
      version="$(sed -n 's/^EMSCRIPTEN_VERSION=//p' "${PPUC_DIR}/platforms/config.sh" | head -1)"
   fi
   echo "${version}"
}

do_fetch() {
   checkout "${VPINBALL_REPO}" "${VPINBALL_SHA}" "${VPINBALL_DIR}" history
   checkout "${PPUC_REPO}" "${PPUC_SHA}" "${PPUC_DIR}"
   local ppuc_emscripten
   ppuc_emscripten="$(sed -n 's/^EMSCRIPTEN_VERSION=//p' "${PPUC_DIR}/platforms/config.sh" | head -1)"
   if [ "${ppuc_emscripten}" != "$(emscripten_version)" ]; then
      echo "Warning: VPX builds with Emscripten $(emscripten_version), ppuc's plugin pins ${ppuc_emscripten}" >&2
   fi
}

# Version stamps, as VPX's and ppuc's own CI set them.
stamp_versions() {
   local start revision sha
   start="$(sed -n 's/^ *VERSION_START_SHA: *//p' "${VPINBALL_DIR}/.github/workflows/vpinball.yml" | head -1)"
   sha="$(git -C "${VPINBALL_DIR}" rev-parse --short HEAD)"
   revision="$(git -C "${VPINBALL_DIR}" rev-list --count "${start}..HEAD" 2>/dev/null || echo 9999)"
   perl -i -pe"s/9999/${revision}/g; s/unknown/${sha}/g" "${VPINBALL_DIR}/src/core/git_version.h"
   sha="$(git -C "${PPUC_DIR}" rev-parse --short HEAD)"
   perl -i -pe's/^#define PPUC_EXECUTABLE_SHA .*/#define PPUC_EXECUTABLE_SHA "'"${sha}"'"/' "${PPUC_DIR}/src/ppuc_version.h"
}

do_build() {
   if [ -z "${EMSDK:-}" ] || ! command -v emcc > /dev/null; then
      echo "Emscripten is not set up: install emsdk $(emscripten_version) and source emsdk_env.sh" >&2
      exit 1
   fi
   stamp_versions
   VPINBALL_SOURCE_DIR="${VPINBALL_DIR}" "${PPUC_DIR}/platforms/wasm/wasm64/build-vpinball.sh"
}

do_stage() {
   rm -rf "${SITE}"
   mkdir -p "${SITE}"
   # What VPX's own CI stages (build-wasm in its .github/workflows/vpinball.yml). The logo's files
   # by pattern: one PNG once, four WebP since vpinball 53174468b.
   cp "${VPX_BUILD}"/vpinball.{html,js,wasm,data} "${VPX_BUILD}/favicon.png" \
      "${VPX_BUILD}"/vpinball-logo* \
      "${VPX_BUILD}"/{sw,monaco-editor}.js \
      "${VPX_BUILD}"/{blankTable,strippedTable,exampleTable,lightSeqTable}.zip "${SITE}/"
   cp -r "${VPX_BUILD}/monaco" "${SITE}/"
   # PPUC's additions to VPX's page: the plugin is on (web/ppuc-enable.js), and rules from a project
   # folder (web/ppuc-rules.js).
   cp "${ROOT}"/web/{ppuc-enable,ppuc-rules}.js "${SITE}/"
   perl -0pi -e 's{</body>}{<script src="ppuc-enable.js"></script><script src="ppuc-rules.js"></script></body>}' "${SITE}/vpinball.html"
   grep -q 'ppuc-enable.js.*ppuc-rules.js' "${SITE}/vpinball.html"
   cp "${SITE}/vpinball.html" "${SITE}/index.html"
   cp "${VPINBALL_DIR}/LICENSE" "${SITE}/LICENSE-vpinball"
   cp "${PPUC_DIR}/LICENSE" "${SITE}/LICENSE-ppuc"
   cp "${PPUC_DIR}/THIRD-PARTY-NOTICES.md" "${SITE}/THIRD-PARTY-NOTICES-ppuc.md"
   cat > "${SITE}/build.json" <<JSON
{
  "vpinball": { "repository": "${VPINBALL_REPO}", "sha": "$(git -C "${VPINBALL_DIR}" rev-parse HEAD)" },
  "ppuc": { "repository": "${PPUC_REPO}", "sha": "$(git -C "${PPUC_DIR}" rev-parse HEAD)" },
  "emscripten": "$(emcc -dumpversion 2>/dev/null || emscripten_version)"
}
JSON
   ls -l "${SITE}"
}

case "${1:-all}" in
   fetch) do_fetch ;;
   build) do_build ;;
   stage) do_stage ;;
   emscripten) emscripten_version ;;
   all) do_fetch; do_build; do_stage ;;
   *) echo "usage: tools/build.sh [fetch|build|stage|emscripten]" >&2; exit 1 ;;
esac
