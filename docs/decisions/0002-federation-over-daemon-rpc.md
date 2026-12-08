# 0002: Talk to other hosts over Paseo daemon RPC

## Context

The first host monitor reached other machines with SSH and HTTP probes. That needs extra setup and only works on some networks.

## Decision

Use Paseo's own connections: `useHosts()` plus plugin RPC on each host's daemon. No SSH probes, no extra HTTP server.

## Consequences

- Works over LAN, Tailscale, or Paseo Relay.
- No extra ports or SSH keys.
- A host only shows up if Paseo is connected to it and runs the plugin.
