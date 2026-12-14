export LC_ALL=C
exec 2>/dev/null
[ "$(uname -s)" = Linux ] || { echo '@unsupported'; exit 0; }
echo '@host'
uname -n
echo '@kernel'
uname -rm
echo '@os'
grep '^PRETTY_NAME=' /etc/os-release
echo '@cpu'
head -n 1 /proc/stat
echo '@mem'
cat /proc/meminfo
echo '@net'
cat /proc/net/dev
echo '@load'
cat /proc/loadavg
echo '@seconds'
cat /proc/uptime
echo '@uptime'
uptime
echo '@mounts'
df -kP
echo '@end'
