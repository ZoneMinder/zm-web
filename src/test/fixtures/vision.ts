import type { VisionProvider, VisionSettings } from '@/api/vision';

const company = (name: string, label: string): VisionProvider => ({
  name, label, needs_key: true, needs_address: false, default_address: `https://api.${name}.example/v1`, pictures_leave_network: true,
});

/** `GET /zmnext/vision`, with nothing set. */
export const visionSettings = (over: Partial<VisionSettings> = {}): VisionSettings => ({
  configured: false,
  provider: null,
  model: null,
  server_url: null,
  allow_data_collection: false,
  has_key: false,
  pictures_leave_network: null,
  problems: [],
  cameras_on: 0,
  cameras_on_hidden: 0,
  providers: [
    { name: 'local', label: 'Local server', needs_key: false, needs_address: false, default_address: 'http://localhost:8080/v1/chat/completions', pictures_leave_network: null },
    company('openai', 'OpenAI'),
    company('openrouter', 'OpenRouter'),
    { name: 'custom', label: 'Other server', needs_key: false, needs_address: true, default_address: null, pictures_leave_network: null },
  ],
  ...over,
});
