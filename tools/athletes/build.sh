#!/usr/bin/env bash
# Builds the two athletes and the crowd from MakeHuman data (CC0).
#
#   tools/athletes/build.sh <work folder> [dress pack skins mesh crowd]
#
# The work folder holds the inputs and the intermediate files:
#   env/         uv venv -p 3.13 env && uv pip install -p env/bin/python bpy==5.2.6 pillow numpy \
#                  --index-url https://download.blender.org/pypi/ --extra-index-url https://pypi.org/simple
#   makehuman/   git clone --depth 1 https://github.com/makehumancommunity/makehuman.git
#   assets/      unzip makehuman_system_assets_cc0.zip from files2.makehumancommunity.org
# Set DEST to write somewhere other than public/static/sets.
set -euo pipefail
work=$(cd "$1" && pwd)
shift
here=$(cd "$(dirname "$0")" && pwd)
dest=${DEST:-$here/../../public/static/sets}
data=$work/makehuman/makehuman/data
assets=$work/assets
out=$work/out
mkdir -p "$out" "$dest/players"

run() {
  local script=$1 log
  shift
  log=$out/$script-$(basename "$*" | tr ' ,' '--').log
  "$work/env/bin/python" -I -B "$here/$script.py" "$data" "$assets" "$out" "$@" >"$log" 2>&1 || { tail -20 "$log"; return 1; }
}
finish() { for job in $(jobs -p); do wait "$job"; done; }

for step in ${@:-dress pack skins mesh crowd}; do
  echo "$step"
  case $step in
    dress) for who in A B; do for part in shorts shirt; do run dress $who $part & done; finish; done ;;
    pack) for who in A B; do run pack $who & done; finish ;;
    skins) for what in A B eyes; do run ship "$dest/players" $what & done; finish ;;
    mesh) run ship "$dest/players" mesh ;;
    crowd)
      for i in 0 1 2 3 4 5 6 7; do run crowd $i,$((i + 8)),$((i + 16)) & done
      finish
      run crowd join "$dest/gallery.mesh.gz"
      ;;
    *) echo "unknown step: $step" >&2; exit 1 ;;
  esac
done
