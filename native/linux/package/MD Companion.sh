#!/bin/sh
# Starts MD Companion from the Ports menu of BananaOS. Its output goes into MDCompanion/MDCompanion.log.
APP=$(cd "$(dirname "$0")" && pwd)/MDCompanion
cd "$APP" || exit 1
{ [ -e MDCompanion.log ] || [ -L MDCompanion.log ]; } && mv -f MDCompanion.log MDCompanion.old.log
# On a full card a failed redirection in `exec` would end the shell.
LOG=MDCompanion.log
(: > "$LOG") 2> /dev/null || LOG=/dev/null
exec > "$LOG" 2>&1
echo "$(date), $(uname -sr)"

# The menu turns the lower panel's backlight off for programs that use one panel, and writes the backlight's path here.
if [ -f /run/banana/panel-off ]; then
    read -r light < /run/banana/panel-off
    case $light in *..*) ;; /sys/class/backlight/*) [ -w "$light/bl_power" ] && echo 0 > "$light/bl_power" ;; esac
fi

set -- "$APP" "$(cd "$APP/../.." && pwd)/megadrive"
# The ROM folder of the second memory card, while one is in.
if [ -f /run/banana/sd2/roms ]; then
    read -r second < /run/banana/sd2/roms
    case $second in /*) set -- "$@" "$second/megadrive" ;; esac
fi
exec ./mdcompanion "$@"
