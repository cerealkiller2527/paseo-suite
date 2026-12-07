import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const SETTINGS_SCREEN_ID = "vitals-settings";
export const FLEET_SCREEN_ID = "fleet";

export const peerConfigSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(["ssh", "http"]),
  target: z.string().min(1),
  token: z.string().optional(),
  enabled: z.boolean().default(true),
});

export type PeerConfig = z.infer<typeof peerConfigSchema>;

export const vitalsSettingsSchema = z.object({
  showGpuInSidebar: z.boolean().default(true),
  showDiskInSidebar: z.boolean().default(true),
  showTopProcesses: z.boolean().default(true),
  sampleIntervalMs: z.number().int().min(1000).max(10000).default(2000),
  autoDiscoverSshHosts: z.boolean().default(true),
  peers: z.array(peerConfigSchema).default([]),
  telemetryServerEnabled: z.boolean().default(false),
  telemetryServerHost: z.string().default("127.0.0.1"),
  telemetryServerPort: z.number().int().min(1024).max(65535).default(7474),
  telemetryServerToken: z.string().default(""),
});

export type VitalsSettings = z.infer<typeof vitalsSettingsSchema>;

export const hostVitalsSettings = defineSettings({
  id: "vitals",
  scope: "host",
  version: 1,
  schema: vitalsSettingsSchema,
});

export const DEFAULT_VITALS_SETTINGS: VitalsSettings = vitalsSettingsSchema.parse({});

export function parseVitalsSettings(raw: unknown): VitalsSettings {
  const result = vitalsSettingsSchema.safeParse(raw ?? {});
  return result.success ? result.data : DEFAULT_VITALS_SETTINGS;
}

export const memoryPressureSchema = z.enum(["normal", "warning", "critical"]);
export type MemoryPressure = z.infer<typeof memoryPressureSchema>;

export const memoryUsageSchema = z.object({
  totalBytes: z.number(),
  usedBytes: z.number(),
  cachedBytes: z.number().nullable(),
  pressure: memoryPressureSchema.nullable(),
});
export type MemoryUsage = z.infer<typeof memoryUsageSchema>;

export const gpuUsageSchema = z.object({
  model: z.string(),
  cores: z.number().nullable(),
  devicePercent: z.number(),
  rendererPercent: z.number().nullable(),
  tilerPercent: z.number().nullable(),
  inUseBytes: z.number().nullable(),
  allocatedBytes: z.number().nullable(),
  memoryTotalBytes: z.number().nullable(),
  source: z.enum(["ioreg", "nvidia-smi"]),
});
export type GpuUsage = z.infer<typeof gpuUsageSchema>;

export const diskUsageSchema = z.object({
  mount: z.string(),
  device: z.string(),
  fsType: z.string(),
  totalBytes: z.number(),
  usedBytes: z.number(),
  availableBytes: z.number(),
});
export type DiskUsage = z.infer<typeof diskUsageSchema>;

export const processInfoSchema = z.object({
  pid: z.number(),
  name: z.string(),
  cpuPercent: z.number(),
  rssBytes: z.number(),
});
export type ProcessInfo = z.infer<typeof processInfoSchema>;

export const sampleSchema = z.object({
  at: z.number(),
  cpuPercent: z.number(),
  memoryPercent: z.number(),
  gpuPercent: z.number().nullable(),
  rxBytesPerSec: z.number(),
  txBytesPerSec: z.number(),
});
export type HostSample = z.infer<typeof sampleSchema>;

export const hostSourceSchema = z.enum(["local", "paseo-ssh", "peer-ssh", "peer-http"]);
export type HostSource = z.infer<typeof hostSourceSchema>;

export const hostStatusSchema = z.enum(["online", "degraded", "offline"]);
export type HostHealthStatus = z.infer<typeof hostStatusSchema>;

export const hostSnapshotSchema = z.object({
  id: z.string(),
  label: z.string(),
  paseoServerId: z.string().nullable(),
  source: hostSourceSchema,
  status: hostStatusSchema,
  error: z.string().nullable(),
  hostname: z.string(),
  platform: z.string(),
  uptimeSeconds: z.number(),
  cpuCount: z.number(),
  cpuModel: z.string(),
  loadAverage: z.tuple([z.number(), z.number(), z.number()]),
  memory: memoryUsageSchema,
  gpu: gpuUsageSchema.nullable(),
  network: z
    .object({
      rxTotalBytes: z.number(),
      txTotalBytes: z.number(),
    })
    .nullable(),
  disks: z.array(diskUsageSchema),
  topCpuProcesses: z.array(processInfoSchema),
  topMemoryProcesses: z.array(processInfoSchema),
  sampleIntervalMs: z.number(),
  current: sampleSchema,
  history: z.array(sampleSchema),
  lastUpdatedAt: z.number(),
});
export type HostSnapshot = z.infer<typeof hostSnapshotSchema>;

export const discoveredSshHostSchema = z.object({
  registrationId: z.string(),
  serverId: z.string().nullable(),
  label: z.string(),
  target: z.string(),
  paseoStatus: z.string(),
  polling: z.boolean(),
});
export type DiscoveredSshHost = z.infer<typeof discoveredSshHostSchema>;

export const telemetryServerStatusSchema = z.object({
  running: z.boolean(),
  url: z.string().nullable(),
  error: z.string().nullable(),
});
export type TelemetryServerStatus = z.infer<typeof telemetryServerStatusSchema>;

export const vitalsSnapshotOutputSchema = z.object({
  local: hostSnapshotSchema,
  peers: z.array(hostSnapshotSchema),
  discoveredSshHosts: z.array(discoveredSshHostSchema),
  telemetryServer: telemetryServerStatusSchema,
});
export type VitalsSnapshotPayload = z.infer<typeof vitalsSnapshotOutputSchema>;

export const vitalsSnapshotRpc = defineRpc({
  name: "vitals.snapshot",
  input: z.object({}),
  output: vitalsSnapshotOutputSchema,
});

export const refreshVitalsRpc = defineRpc({
  name: "vitals.refresh",
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});
