#!/bin/zsh
# Rebuild every character and weapon asset in assets/ with Blender (about a minute on an M4 Pro).
#   scripts/characters/build.sh [WORK_DIR]
# Needs Blender 5.2+, ImageMagick and npx. Independent stages run side by side.
set -e
HERE=${0:a:h}; ASSETS=${HERE:h:h}/assets; ROOT=${1:-${HERE:h:h}/.characters}
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
BUNDLE=human-base-meshes-bundle-v1.4.1
mkdir -p $ROOT/hbm $ROOT/work/out $ROOT/work/opt
if [[ ! -d $ROOT/hbm/$BUNDLE ]]; then
  curl -fL -o $ROOT/hbm/$BUNDLE.zip https://download.blender.org/demo/asset-bundles/human-base-meshes/$BUNDLE.zip
  unzip -q -d $ROOT/hbm $ROOT/hbm/$BUNDLE.zip
fi
stage(){ local log=$ROOT/work/log_${1%.py}_${2:-all}.txt; $B -b --python-exit-code 1 -P $HERE/$1 -- $ROOT ${@:2} >$log 2>&1 || { echo "failed: $*"; tail -15 $log; return 1; } }
all(){ local p; for p in $pids; do wait $p; done; pids=() }
gltf(){ npx -y @gltf-transform/cli@4 "$@" >/dev/null }
pids=()
echo "base mesh, rig, weapons";   stage 6_weapons.py & weapons=$!; stage 0_base.py; stage 1_rig.py
echo "cloth simulation";          for g in Pants ShirtCT JacketT; do stage 2_cloth.py $g & pids+=($!); done; all; stage 2_join.py; wait $weapons
echo "gear, bake, grips, animation";   for t in ct t; do ( stage 3_gear.py $t && stage 4_bake.py $t && stage 5_animate.py $t ) & pids+=($!); done; all
echo "compress"
cd $ROOT/work
for n in operator-ct operator-t arms-ct arms-t weapons; do
  ( gltf resample out/$n.glb opt/$n.r.glb && gltf weld opt/$n.r.glb opt/$n.w.glb && gltf quantize opt/$n.w.glb $ASSETS/$n.glb --quantize-position 14 --quantize-normal 8 --quantize-texcoord 14 ) & pids+=($!)
done
for t in ct t; do
  magick ${t}_COL.png -quality 80 -define webp:method=6 $ASSETS/operator-$t-color.webp & pids+=($!)
  magick ${t}_NRM.png -resize 1024x1024 -quality 82 -define webp:method=6 $ASSETS/operator-$t-normal.webp & pids+=($!)
  magick ${t}_RGH.png -colorspace Gray -quality 70 $ASSETS/operator-$t-rough.webp & pids+=($!)
done
all; ls -l $ASSETS
