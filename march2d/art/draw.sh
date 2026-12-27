#!/usr/bin/env bash
# draw.sh <blender python> <folder> <parts...> : draws parts of the world, two at a time
P=$1 O=$2; shift 2; cd "$(dirname "$0")"; mkdir -p $O; printf '%s\n' "$@" | T=2 xargs -P2 -I{} sh -c "$P -W ignore world.py $O {} > $O/{}.log 2>&1; grep -E 'Error|line ' $O/{}.log | tail -3; echo {} done"
