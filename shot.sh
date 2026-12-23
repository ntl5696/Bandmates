#!/bin/sh
# usage: shot.sh name path [width height]
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
W=${3:-1366}; H=${4:-900}
"$EDGE" --headless=new --disable-gpu --hide-scrollbars --virtual-time-budget=8000 --window-size=$W,$H --screenshot="C:/Users/namle/AppData/Local/Temp/claude/s/960009113992/scratchpad/$1.png" "http://localhost:3123$2" >/dev/null 2>&1
