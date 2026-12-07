import { defineRpc, defineSettings, settingsRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const SETTINGS_SCREEN_ID = "vitals-settings";
export const FLEET_SCREEN_ID = "fleet";
export const HISTORY_LENGTH = 30;

export const vitalsSettingsSchema = z.object({
  showSidebar: z.boolean().default(true).catch(true),
  showGpuInSidebar: z.boolean().default(true).catch(true),
  showDiskInSidebar: z.boolean().default(true).catch(true),
  sampleIntervalMs: z.number().int().min(1000).max(10000).default(2000).catch(2000),
});

export type VitalsSettings = z.infer<typeof vitalsSettingsSchema>;

export const hostVitalsSettings = defineSettings({
  id: "vitals",
  scope: "host",
  version: 1,
  schema: vitalsSettingsSchema,
});

export const vitalsSettingsRpc = settingsRpc(hostVitalsSettings.id);

export const DEFAULT_VITALS_SETTINGS: VitalsSettings = vitalsSettingsSchema.parse({});

export function parseVitalsSettings(raw: unknown = DEFAULT_VITALS_SETTINGS): VitalsSettings {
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

export const sampleSchema = z.object({
  at: z.number(),
  cpuPercent: z.number(),
  memoryPercent: z.number(),
  gpuPercent: z.number().nullable(),
  rxBytesPerSec: z.number(),
  txBytesPerSec: z.number(),
});
export type HostSample = z.infer<typeof sampleSchema>;

export const hostStatusSchema = z.enum(["online", "degraded", "offline"]);
export type HostHealthStatus = z.infer<typeof hostStatusSchema>;

export const hostSnapshotSchema = z.object({
  id: z.string(),
  label: z.string(),
  paseoServerId: z.string(),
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
  sampleIntervalMs: z.number(),
  current: sampleSchema,
  history: z.array(sampleSchema).max(HISTORY_LENGTH),
  lastUpdatedAt: z.number(),
});
export type HostSnapshot = z.infer<typeof hostSnapshotSchema>;

export const hostIdentityRpc = defineRpc({
  name: "vitals.identity",
  input: z.object({}),
  output: z.object({
    serverId: z.string(),
    protocol: z.literal(1),
  }),
});

export const vitalsSnapshotRpc = defineRpc({
  name: "vitals.snapshot",
  input: z.object({}),
  output: z.object({
    host: hostSnapshotSchema,
  }),
});

export const refreshVitalsRpc = defineRpc({
  name: "vitals.refresh",
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});
