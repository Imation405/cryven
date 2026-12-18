#!/bin/bash
# Запись эталонных кадров ARP / IPv4 / ICMP для тестов кодеков netsim (задача T3).
#
# Кадры собирает настоящее ядро Linux, но в трёх временных изолированных сетевых
# пространствах (netns) с учебными адресами:
#
#   pc1 (10.0.1.10) —— r1 (10.0.1.1 | 10.0.2.1) —— pc2 (10.0.2.20)
#
# Сеть хоста не затрагивается и в запись не попадает. По завершении (и при ошибке)
# пространства удаляются.
#
# Запуск — от root:  bash capture-netns.sh [папка_для_результата]
# Результат: seg1.pcap (линк pc1—r1) и seg2.pcap (линк r1—pc2). Если скрипт запущен через
# sudo, файлы получают владельца, вызвавшего sudo.
# Из записей получен linux-netns.json (кадры в hex, без изменений).

set -euo pipefail

OUT_DIR=${1:-$PWD/cryven-vectors}
NS_PC1=cryven-pc1
NS_R1=cryven-r1
NS_PC2=cryven-pc2
TMP=$(mktemp -d /tmp/cryven-capture.XXXXXX)
PIDS=()

[ "$(id -u)" -eq 0 ] || { echo "Нужен root" >&2; exit 1; }
command -v tcpdump >/dev/null || { echo "Не найден tcpdump" >&2; exit 1; }

cleanup() {
  for p in "${PIDS[@]}"; do kill -INT "$p" 2>/dev/null || true; done
  sleep 1
  for ns in $NS_PC1 $NS_R1 $NS_PC2; do ip netns del "$ns" 2>/dev/null || true; done
  rm -rf "$TMP"
}
trap cleanup EXIT

for ns in $NS_PC1 $NS_R1 $NS_PC2; do
  ip netns del "$ns" 2>/dev/null || true
  ip netns add "$ns"
  # Без IPv6 — иначе в запись попадут ND/MLD, они не нужны для этапа 0.
  ip netns exec "$ns" sh -c 'echo 1 > /proc/sys/net/ipv6/conf/all/disable_ipv6; echo 1 > /proc/sys/net/ipv6/conf/default/disable_ipv6'
  ip -n "$ns" link set lo up
done

# Линки создаются сразу внутри netns, на хосте интерфейсов не появляется.
ip link add p1 netns $NS_PC1 type veth peer name r1a netns $NS_R1
ip link add r1b netns $NS_R1 type veth peer name p2 netns $NS_PC2

ip -n $NS_PC1 link set p1  address 00:50:79:66:68:01
ip -n $NS_R1  link set r1a address 02:00:00:00:10:01
ip -n $NS_R1  link set r1b address 02:00:00:00:10:02
ip -n $NS_PC2 link set p2  address 00:50:79:66:68:02

ip -n $NS_PC1 addr add 10.0.1.10/24 dev p1
ip -n $NS_R1  addr add 10.0.1.1/24  dev r1a
ip -n $NS_R1  addr add 10.0.2.1/24  dev r1b
ip -n $NS_PC2 addr add 10.0.2.20/24 dev p2

ip -n $NS_PC1 link set p1 up
ip -n $NS_R1  link set r1a up
ip -n $NS_R1  link set r1b up
ip -n $NS_PC2 link set p2 up

ip -n $NS_PC1 route add default via 10.0.1.1
ip -n $NS_PC2 route add default via 10.0.2.1
ip netns exec $NS_R1 sh -c 'echo 1 > /proc/sys/net/ipv4/ip_forward'

# Запись с интерфейсов маршрутизатора: видно оба сегмента. -Z root — чтобы tcpdump
# не терял права на запись файла после сброса привилегий.
ip netns exec $NS_R1 tcpdump -Z root -U -s 0 -i r1a -w "$TMP/seg1.pcap" 'arp or ip' 2>"$TMP/tcpdump1.log" &
PIDS+=($!)
ip netns exec $NS_R1 tcpdump -Z root -U -s 0 -i r1b -w "$TMP/seg2.pcap" 'arp or ip' 2>"$TMP/tcpdump2.log" &
PIDS+=($!)
sleep 2

pc1() { ip netns exec $NS_PC1 "$@" || true; }

pc1 ping -c 3 -i 0.2 -W 1 10.0.2.20              # ARP на обоих сегментах, пересылка с TTL-1
pc1 ping -c 1 -W 1 -s 0 10.0.2.20                 # эхо без данных
pc1 ping -c 1 -W 1 -s 1 10.0.2.20                 # нечётная длина (контрольная сумма ICMP)
pc1 ping -c 1 -W 1 -s 1472 -M do 10.0.2.20        # максимальный кадр без фрагментации, DF=1
pc1 ping -c 1 -W 1 -s 2000 -M dont 10.0.2.20      # фрагментация IPv4 (MF, смещение)
pc1 ping -c 1 -W 1 -t 1 10.0.2.20                 # TTL=1 → ICMP Time Exceeded от r1
pc1 ping -c 1 -W 1 -Q 0x10 10.0.2.20              # ненулевой DSCP/ToS
pc1 ping -c 1 -W 1 10.0.3.5                       # нет маршрута на r1 → ICMP Destination Unreachable
pc1 ping -c 2 -i 0.5 -W 1 10.0.1.99               # ARP-запросы без ответа
ip netns exec $NS_PC1 sh -c 'ip neigh flush dev p1; ping -c 1 -W 1 10.0.1.1' || true  # ping самого шлюза

sleep 1
for p in "${PIDS[@]}"; do kill -INT "$p" 2>/dev/null || true; done
wait "${PIDS[@]}" 2>/dev/null || true
PIDS=()

OWNER=${SUDO_UID:-0}:${SUDO_GID:-0}
install -d -o "${OWNER%%:*}" -g "${OWNER##*:}" -m 755 "$OUT_DIR"
install -o "${OWNER%%:*}" -g "${OWNER##*:}" -m 644 "$TMP/seg1.pcap" "$TMP/seg2.pcap" "$OUT_DIR/"
echo "Готово:"
ls -la "$OUT_DIR"
cat "$TMP"/tcpdump*.log
