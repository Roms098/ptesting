#!/bin/sh
# pack-web.sh RAW.glb OUT.glb : shrink an exported model for phones (needs @gltf-transform/cli)
set -e; G="${GLTF:-npx --yes @gltf-transform/cli@4.5.1}"; T=$(mktemp -d)
$G dedup "$1" "$T/0.glb"; $G weld "$T/0.glb" "$T/a.glb"; $G simplify "$T/a.glb" "$T/b.glb" --ratio 0.65 --error 0.0006; $G resample "$T/b.glb" "$T/c.glb"; $G webp "$T/c.glb" "$T/d.glb" --quality 90; $G meshopt "$T/d.glb" "$2" --level high
rm -r "$T"
