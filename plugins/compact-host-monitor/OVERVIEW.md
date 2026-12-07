Shows compact CPU, memory, rootless GPU, disk, and top-process telemetry for the Paseo daemon host and connected peer machines in the sidebar footer, popover, and Host Fleet screen.

The sidebar footer renders a compact metric strip with 2px progress underlines and drops disk first, then GPU, on narrow sidebars. When multiple hosts are online or configured, a host count pill appears on the right. Opening the popover shows host switcher pills, an All hosts overview stacking compact host bars, 3-minute sparklines, macOS memory pressure and cached file bytes, Apple Silicon GPU utilization and memory, disk container usage, and top 5 CPU or RAM consumers.

On macOS, RAM accounting reads `/usr/bin/vm_stat` and `kern.memorystatus_vm_pressure_level` via `/usr/sbin/sysctl`, and Apple Silicon GPU utilization and memory are read rootlessly from `/usr/sbin/ioreg -r -d 1 -w 0 -c IOAccelerator` without `sudo`. On Linux, CPU, memory, and local block-backed disks are read from `/proc/stat`, `/proc/meminfo`, and `/proc/mounts`, with optional `nvidia-smi` GPU readings when available. Top processes come from `ps` and display sanitized command basenames only.

Requirements: Paseo 0.18.0 or later on macOS or Linux. Multi-host SSH polling requires non-interactive SSH key access (`BatchMode=yes`, `ConnectTimeout=2`) and never prompts for passwords.

Settings under Settings > Plugins > Host Vitals let you toggle GPU, disk, and top consumers, adjust the sampling interval, toggle automatic discovery of Paseo `ssh://` hosts, add custom SSH or HTTP peer endpoints, and optionally enable a bearer-token-protected `/vitals` JSON HTTP server (off by default).
