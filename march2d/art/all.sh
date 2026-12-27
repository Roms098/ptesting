#!/usr/bin/env bash
# all.sh <blender python> <folder> [people] : draws the people, four at a time
P=$1 O=$2; shift 2; cd "$(dirname "$0")"; printf '%s\n' "${@:-hero captain orc spear raider goblin bow rbow}" | tr ' ' '\n' | T=1 xargs -P4 -I{} sh -c "$P -W ignore people.py {} $O > $O/{}.log 2>&1 && python3 -I sheet.py $O {} || tail -5 $O/{}.log"
