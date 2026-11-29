export interface ApiErrorBody {
  code: string;
  message: string;
  hint?: string;
  retryable?: boolean;
  detail?: string;
  extra?: Record<string, unknown>;
}

export interface AppEvent {
  type: string;
  data: any;
}

export interface SystemInfo {
  app: string;
  version: string;
  portable: boolean;
  frozen: boolean;
  shell: boolean;
  data_dir: string;
  logs_dir: string;
}

export interface AppSettings {
  general: {
    language: "auto" | "en" | "fr";
    notifications: boolean;
    auto_update: boolean;
    reduce_motion: boolean;
    startup_page: "home" | "live" | "guide" | "movies" | "series" | "last";
  };
  privacy: { clear_temp_on_exit: boolean };
  advanced: { debug_mode: boolean; ffmpeg_path: string; api_port: number };
}
