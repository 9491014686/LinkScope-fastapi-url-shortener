import axios from "axios";
import type {
  RedirectCheckResponse,
  UrlListResponse,
  UrlRecord,
  UrlStats,
} from "../types/api";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000",
  headers: { "Content-Type": "application/json" },
  timeout: 10000,
});

export const getUrls = (page: number) =>
  api.get<UrlListResponse>("/api/urls", { params: { page } });

export const postUrl = (long_url: string, ttl_days: number) =>
  api.post<UrlRecord>("/api/urls", { long_url, ttl_days });

export const getUrlStats = (id: number) =>
  api.get<UrlStats>(`/api/urls/${id}/stats`);

export const deleteUrl = (id: number) => api.delete(`/api/urls/${id}`);

export const checkRedirect = (shortCode: string) =>
  api.get<RedirectCheckResponse>(
    `/api/urls/${encodeURIComponent(shortCode)}/redirect`,
  );
