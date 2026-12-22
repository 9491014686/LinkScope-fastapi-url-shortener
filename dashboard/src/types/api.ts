export interface UrlRecord {
  id: number;
  short_code: string;
  short_url: string;
  long_url: string;
  clicks: number;
  created_at: string;
  expires_at: string | null;
}

export interface UrlListResponse {
  items: UrlRecord[];
  page: number;
  page_size: number;
  total: number;
}

export interface UrlStats extends UrlRecord {
  clicks_by_day: Array<{
    date: string;
    clicks: number;
  }>;
}

export interface RedirectCheckResponse {
  short_url: string;
  target_url: string;
}
