import { apiDelete, apiGet, apiPost, apiPut } from './client';

/**
 * Written descriptions of events, by a vision model. One provider serves the
 * whole server; each monitor on zm-next has its own switches. An older zm-api
 * answers 404 to all of it.
 */

export interface VisionProvider {
  name: string;
  /** English, for the operator to read. */
  label: string;
  /** False: a key can be given, and none is needed. */
  needs_key: boolean;
  /** It has no address of its own. */
  needs_address: boolean;
  default_address: string | null;
  /** Null when the address decides. */
  pictures_leave_network: boolean | null;
}

export interface VisionSettings {
  configured: boolean;
  provider: string | null;
  model: string | null;
  /** Null: the provider's `default_address`. */
  server_url: string | null;
  /** Only OpenRouter listens to it. */
  allow_data_collection: boolean;
  has_key: boolean;
  /** Null only while nothing is configured. */
  pictures_leave_network: boolean | null;
  problems: string[];
  /** Cameras switched on that take their provider from here, set or not, as far as this user may see them. */
  cameras_on: number;
  /** The same for cameras this user may not see. */
  cameras_on_hidden: number;
  providers: VisionProvider[];
}

export interface VisionUpdate {
  provider: string;
  model: string;
  server_url: string | null;
  allow_data_collection: boolean;
  /** Left out keeps the stored key, null removes it. */
  api_key?: string | null;
}

export interface VisionTestResult {
  ok: boolean;
  answer: string | null;
  /** What the test picture shows. */
  picture: string;
  took_ms: number;
  error: { code: string; message: string } | null;
}

export interface MonitorVisionSwitches {
  describe_events: boolean;
  review_events: boolean;
}

export interface MonitorVision extends MonitorVisionSwitches {
  monitor_id: number;
  /** False while the monitor is on zmc, or a stored pipeline is in charge. */
  in_use: boolean;
  /** Null when the server has none. */
  provider: string | null;
  pictures_leave_network: boolean | null;
  /** Why something that is switched on doesn't work. */
  problems: string[];
}

export async function getVisionSettings(): Promise<VisionSettings> {
  return apiGet<VisionSettings>('/zmnext/vision');
}

export async function saveVisionSettings(settings: VisionUpdate): Promise<VisionSettings> {
  return apiPut<VisionUpdate, VisionSettings>('/zmnext/vision', settings);
}

/** Forget the provider and its key. The monitors keep their switches. */
export async function removeVisionSettings(): Promise<VisionSettings> {
  return apiDelete<VisionSettings>('/zmnext/vision');
}

/** Have the provider describe a picture zm-api draws. Takes up to 30 seconds, and 409 means that one is running. */
export async function testVisionSettings(settings: VisionUpdate): Promise<VisionTestResult> {
  return apiPost<VisionUpdate, VisionTestResult>('/zmnext/vision/test', settings);
}

export async function getMonitorVision(monitorId: number): Promise<MonitorVision> {
  return apiGet<MonitorVision>(`/monitors/${monitorId}/vision`);
}

export async function saveMonitorVision(monitorId: number, switches: MonitorVisionSwitches): Promise<MonitorVision> {
  return apiPut<MonitorVisionSwitches, MonitorVision>(`/monitors/${monitorId}/vision`, switches);
}
