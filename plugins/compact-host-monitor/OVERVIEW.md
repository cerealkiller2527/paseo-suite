Shows compact CPU, memory, rootless GPU, network, and disk telemetry for every Paseo daemon running Host Vitals in the sidebar footer, popover, and Host Fleet screen.

The sidebar footer renders a compact metric strip with 2px progress underlines and drops disk first, then GPU, on narrow sidebars. When multiple Paseo hosts are connected, a host count pill appears on the right. Opening the popover shows host switcher pills, an All hosts overview stacking compact host bars, 30-point sparklines, macOS memory pressure and cached file bytes, Apple Silicon or NVIDIA GPU utilization and memory, network RX/TX rates, and disk usage.

Multi-host discovery runs through Paseo's built-in daemon-to-daemon federation over whatever transport Paseo already uses (LAN, Tailscale, or Paseo Relay) without manual peer setup, SSH probing, or separate telemetry ports. Connected Paseo hosts that do not have Host Vitals installed yet appear in the Host Fleet screen with live agent counts and an install prompt.

On macOS, memory accounting reads `/usr/bin/vm_stat` and `kern.memorystatus_vm_pressure_level` via `/usr/sbin/sysctl`, network totals read `/usr/sbin/netstat -ibn`, and Apple Silicon GPU utilization and memory are read rootlessly from `/usr/sbin/ioreg -r -d 1 -w 0 -c IOAccelerator`. On Linux, CPU, memory, network, and local block-backed disks are read from `/proc/stat`, `/proc/meminfo`, `/proc/net/dev`, and `/proc/mounts`, with `nvidia-smi` GPU readings when available.

Requirements: Paseo 0.19.0 or later on macOS or Linux.

Settings under Settings > Plugins > Host Vitals let you show or hide the sidebar footer strip, toggle GPU and disk metrics in the sidebar, and adjust the sampling interval.
